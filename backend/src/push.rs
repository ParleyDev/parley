//! Push notifications for the native apps: Firebase Cloud Messaging (HTTP v1) for Android, and Apple's push service
//! (APNs) directly for iOS. Configured in Instance Settings: `fcm_service_account` (a Firebase service-account JSON)
//! and `apns_key` / `apns_key_id` / `apns_team_id` / `apns_topic` (an APNs auth key, .p8); the `*_endpoint` settings
//! replace the Google and Apple hosts for tests. iOS tokens go through FCM only when APNs isn't set up (an app built
//! with the Firebase SDK). Without either, tokens are stored but nothing is sent. Pushes go to users who are mentioned or DM'd while
//! they have no open socket anywhere, honouring their mute settings; dead tokens are dropped on UNREGISTERED.

use crate::state::AppState;
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use uuid::Uuid;

#[derive(Deserialize)]
struct ServiceAccount { project_id: String, client_email: String, private_key: String }

struct Fcm { project: String, email: String, key: jsonwebtoken::EncodingKey, endpoint: String }

/// OAuth access tokens by service-account email (they last an hour).
static TOKENS: OnceLock<Mutex<HashMap<String, (String, Instant)>>> = OnceLock::new();

/// Parse the service account out of Instance Settings; Err(message) when it is set but unusable.
pub fn parse(json: &str) -> Result<(String, String), String> {
    let sa: ServiceAccount = serde_json::from_str(json).map_err(|e| format!("not a service-account JSON: {e}"))?;
    jsonwebtoken::EncodingKey::from_rsa_pem(sa.private_key.as_bytes()).map_err(|e| format!("private_key: {e}"))?;
    Ok((sa.project_id, sa.client_email))
}

async fn fcm(state: &AppState) -> Option<Fcm> {
    let s = crate::routes::admin::load_settings(&state.db).await.ok()?;
    if s.fcm_service_account.trim().is_empty() { return None; }
    let sa: ServiceAccount = serde_json::from_str(&s.fcm_service_account).ok()?;
    let key = jsonwebtoken::EncodingKey::from_rsa_pem(sa.private_key.as_bytes()).ok()?;
    Some(Fcm { project: sa.project_id, email: sa.client_email, key, endpoint: s.fcm_endpoint.trim().trim_end_matches('/').to_string() })
}

pub async fn enabled(state: &AppState) -> bool { fcm(state).await.is_some() || apns(state).await.is_some() }

struct Apns { key: jsonwebtoken::EncodingKey, key_id: String, team: String, topic: String, endpoint: String }

/// The bundle ID pushes are addressed to when `apns_topic` is empty.
pub const DEFAULT_APNS_TOPIC: &str = "com.runparley.app";

/// Check an APNs auth key (.p8 contents) before saving it.
pub fn parse_apns_key(pem: &str) -> Result<(), String> {
    jsonwebtoken::EncodingKey::from_ec_pem(pem.trim().as_bytes()).map(|_| ()).map_err(|e| format!("not an APNs .p8 key: {e}"))
}

async fn apns(state: &AppState) -> Option<Apns> {
    let s = crate::routes::admin::load_settings(&state.db).await.ok()?;
    if s.apns_key.trim().is_empty() || s.apns_key_id.trim().is_empty() || s.apns_team_id.trim().is_empty() { return None; }
    let key = jsonwebtoken::EncodingKey::from_ec_pem(s.apns_key.trim().as_bytes()).ok()?;
    let topic = if s.apns_topic.trim().is_empty() { DEFAULT_APNS_TOPIC.to_string() } else { s.apns_topic.trim().to_string() };
    Some(Apns { key, key_id: s.apns_key_id.trim().to_string(), team: s.apns_team_id.trim().to_string(), topic, endpoint: s.apns_endpoint.trim().trim_end_matches('/').to_string() })
}

#[derive(serde::Serialize)]
struct ApnsClaims<'a> { iss: &'a str, iat: i64 }

/// Provider tokens by key ID: Apple wants them reused, and refreshed between 20 and 60 minutes old.
static APNS_JWTS: OnceLock<Mutex<HashMap<String, (String, Instant)>>> = OnceLock::new();

fn apns_jwt(a: &Apns) -> Option<String> {
    let cache = APNS_JWTS.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some((t, at)) = cache.lock().ok()?.get(&a.key_id).cloned() { if at.elapsed() < Duration::from_secs(40 * 60) { return Some(t); } }
    let mut header = jsonwebtoken::Header::new(jsonwebtoken::Algorithm::ES256);
    header.kid = Some(a.key_id.clone());
    let jwt = jsonwebtoken::encode(&header, &ApnsClaims { iss: &a.team, iat: chrono::Utc::now().timestamp() }, &a.key).ok()?;
    if let Ok(mut g) = cache.lock() { g.insert(a.key_id.clone(), (jwt.clone(), Instant::now())); }
    Some(jwt)
}

/// APNs only speaks HTTP/2; one client keeps the connection open between pushes.
fn apns_client() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| reqwest::Client::builder().timeout(Duration::from_secs(15)).build().unwrap_or_default())
}

/// Send one notification through APNs. Builds from Xcode get sandbox tokens, TestFlight and App Store builds
/// production ones: a token production calls bad is tried once on the sandbox. Err((dead, why)).
async fn send_apns(a: &Apns, token: &str, title: &str, body: &str, data: &serde_json::Value, badge: Option<i64>) -> Result<(), (bool, String)> {
    let jwt = apns_jwt(a).ok_or((false, "could not sign the APNs provider token".to_string()))?;
    let mut payload = data.as_object().cloned().unwrap_or_default();
    payload.retain(|_, v| !v.is_null());
    let mut aps = json!({ "alert": { "title": title, "body": body }, "sound": "default" });
    if let Some(c) = data.get("channel_id").and_then(|v| v.as_str()) { aps["thread-id"] = json!(c); }
    // The number on the app icon, as the app itself shows it (iOS sets it from the push; nothing else can while closed).
    if let Some(n) = badge { aps["badge"] = json!(n); }
    payload.insert("aps".into(), aps);
    let hosts: Vec<String> = if a.endpoint.is_empty() { vec!["https://api.push.apple.com".into(), "https://api.sandbox.push.apple.com".into()] } else { vec![a.endpoint.clone()] };
    for (i, host) in hosts.iter().enumerate() {
        let resp = apns_client().post(format!("{host}/3/device/{token}"))
            .header("authorization", format!("bearer {jwt}"))
            .header("apns-topic", &a.topic).header("apns-push-type", "alert").header("apns-priority", "10")
            .json(&payload).send().await.map_err(|e| { tracing::warn!(error = %e, "APNs send failed"); (false, format!("could not reach APNs: {e}")) })?;
        let status = resp.status();
        if status.is_success() { return Ok(()); }
        let reason = resp.json::<serde_json::Value>().await.ok().and_then(|v| v.get("reason").and_then(|r| r.as_str()).map(String::from)).unwrap_or_default();
        if reason == "BadDeviceToken" && i + 1 < hosts.len() { continue; }
        let dead = status.as_u16() == 410 || matches!(reason.as_str(), "BadDeviceToken" | "Unregistered" | "DeviceTokenNotForTopic");
        tracing::warn!(%status, dead, %reason, "APNs send failed");
        return Err((dead, format!("APNs {}: {}", status.as_u16(), if reason.is_empty() { "no reason given" } else { &reason })));
    }
    Err((false, "APNs: no host left to try".into()))
}

#[derive(serde::Serialize)]
struct Claims<'a> { iss: &'a str, scope: &'a str, aud: &'a str, iat: i64, exp: i64 }

fn token_url(f: &Fcm) -> String { if f.endpoint.is_empty() { "https://oauth2.googleapis.com/token".into() } else { format!("{}/token", f.endpoint) } }
fn send_url(f: &Fcm) -> String { if f.endpoint.is_empty() { format!("https://fcm.googleapis.com/v1/projects/{}/messages:send", f.project) } else { format!("{}/v1/projects/{}/messages:send", f.endpoint, f.project) } }

async fn access_token(f: &Fcm) -> Option<String> {
    let cache = TOKENS.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some((t, at)) = cache.lock().ok()?.get(&f.email).cloned() { if at.elapsed() < Duration::from_secs(50 * 60) { return Some(t); } }
    let now = chrono::Utc::now().timestamp();
    let aud = token_url(f);
    let jwt = jsonwebtoken::encode(&jsonwebtoken::Header::new(jsonwebtoken::Algorithm::RS256), &Claims { iss: &f.email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: &aud, iat: now, exp: now + 3600 }, &f.key).ok()?;
    let client = reqwest::Client::new();
    let resp: serde_json::Value = client.post(&aud).form(&[("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"), ("assertion", &jwt)]).send().await.ok()?.json().await.ok()?;
    let token = resp.get("access_token")?.as_str()?.to_string();
    if let Ok(mut g) = cache.lock() { g.insert(f.email.clone(), (token.clone(), Instant::now())); }
    Some(token)
}

/// Send one notification to one device token. Err((dead, why)): a dead token should be removed.
async fn send_one(f: &Fcm, token: &str, title: &str, body: &str, data: &serde_json::Value) -> Result<(), (bool, String)> {
    let at = access_token(f).await.ok_or((false, "could not get a Firebase access token (check the service account)".to_string()))?;
    // FCM data is a map of strings: drop nulls (a DM has no guild) and stringify the rest, or the send is refused.
    let data: serde_json::Map<String, serde_json::Value> = data.as_object().map(|o| o.iter().filter(|(_, v)| !v.is_null())
        .map(|(k, v)| (k.clone(), json!(v.as_str().map(String::from).unwrap_or_else(|| v.to_string())))).collect()).unwrap_or_default();
    let msg = json!({ "message": { "token": token, "notification": { "title": title, "body": body }, "data": data,
        "android": { "priority": "high", "notification": { "channel_id": "messages" } },
        "apns": { "payload": { "aps": { "sound": "default" } } } } });
    let resp = reqwest::Client::new().post(send_url(f)).bearer_auth(at).json(&msg).send().await.map_err(|e| (false, format!("could not reach FCM: {e}")))?;
    if resp.status().is_success() { return Ok(()); }
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    let dead = status.as_u16() == 404 || text.contains("UNREGISTERED") || text.contains("INVALID_ARGUMENT");
    tracing::warn!(%status, dead, "FCM send failed: {}", text.chars().take(200).collect::<String>());
    Err((dead, format!("FCM {}: {}", status.as_u16(), text.chars().take(200).collect::<String>())))
}

/// The number the app shows on its icon for `user`, worked out as the app does (lib/badge.ts): unread mentions in the
/// channels they can see and every unread message in their accepted DMs, plus incoming friend requests and message
/// requests.
pub async fn badge_count(db: &sqlx::PgPool, user: Uuid) -> i64 {
    let guilds: Vec<(Uuid,)> = sqlx::query_as("SELECT m.guild_id FROM guild_members m JOIN guilds g ON g.id = m.guild_id WHERE m.user_id = $1 AND g.state = 'active'")
        .bind(user).fetch_all(db).await.unwrap_or_default();
    let mut channels: Vec<Uuid> = Vec::new();
    for (g,) in guilds { channels.extend(crate::perms::visible_channels(db, g, user).await.unwrap_or_default().into_iter().map(|c| c.id)); }
    let dms = crate::routes::dms::list_dm_channels(db, user).await.unwrap_or_default();
    let accepted: Vec<Uuid> = dms.iter().filter(|d| d.request_state == "accepted").map(|d| d.channel.id).collect();
    let requests = dms.iter().filter(|d| d.request_state == "pending").count() as i64;
    channels.extend(accepted.iter().copied());
    // Muted channels, servers and DMs (and those set to Nothing) don't count towards the icon's number.
    let quiet = silenced(db, user, &channels).await;
    channels.retain(|c| !quiet.contains(c));
    let accepted: Vec<Uuid> = accepted.into_iter().filter(|c| !quiet.contains(c)).collect();
    let mentions: i64 = crate::ws::handler::mention_counts(db, user, &channels, &accepted).await.into_iter().map(|(_, n)| n).sum();
    let friends: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM relationships r JOIN users u ON u.id = r.target_id WHERE r.user_id = $1 AND r.kind = 'incoming' AND u.account_state = 'active'")
        .bind(user).fetch_one(db).await.unwrap_or((0,));
    mentions + friends.0 + requests
}

/// Which of `channels` (server channels, threads or DMs) `user` has silenced: muted (for now or for good) on the
/// channel itself, any channel above it (a thread's channel, its category) or its server, or set to Nothing, the
/// nearest setting deciding as the app does (lib/notify.ts `effective`). Nothing silenced there may alert them: no
/// push, email, ring or app-icon number.
pub async fn silenced(db: &sqlx::PgPool, user: Uuid, channels: &[Uuid]) -> std::collections::HashSet<Uuid> {
    if channels.is_empty() { return Default::default(); }
    // Each channel's settings up its parent chain (depth 0 = the channel), then its server's (depth 100).
    let rows: Vec<(Uuid, i32, String, bool)> = sqlx::query_as(
        "WITH RECURSIVE chain(start, id, parent, depth) AS (
             SELECT c.id, c.id, c.parent_id, 0 FROM channels c WHERE c.id = ANY($2)
             UNION ALL
             SELECT ch.start, p.id, p.parent_id, ch.depth + 1 FROM chain ch JOIN channels p ON p.id = ch.parent WHERE ch.depth < 8
         )
         SELECT ch.start, ch.depth, n.level, COALESCE(n.muted_until > now(), false) FROM chain ch
           JOIN notification_settings n ON n.user_id = $1 AND n.target_id = ch.id
         UNION ALL
         SELECT c.id, 100, n.level, COALESCE(n.muted_until > now(), false) FROM channels c
           JOIN notification_settings n ON n.user_id = $1 AND n.target_id = c.guild_id
          WHERE c.id = ANY($2)",
    ).bind(user).bind(channels).fetch_all(db).await.unwrap_or_default();
    let defaults: HashMap<Uuid, String> = sqlx::query_as("SELECT c.id, g.default_notifications FROM channels c JOIN guilds g ON g.id = c.guild_id WHERE c.id = ANY($1)")
        .bind(channels).fetch_all(db).await.unwrap_or_default().into_iter().collect();
    let mut by: HashMap<Uuid, Vec<(i32, String, bool)>> = HashMap::new();
    for (start, depth, level, muted) in rows { by.entry(start).or_default().push((depth, level, muted)); }
    channels.iter().copied().filter(|c| {
        let mut list = by.remove(c).unwrap_or_default();
        list.sort_by_key(|r| r.0);
        if list.iter().any(|r| r.2) { return true; }
        let level = list.iter().find(|r| r.1 != "default").map(|r| r.1.clone()).or_else(|| defaults.get(c).cloned()).unwrap_or_else(|| "all".into());
        level == "nothing"
    }).collect()
}

/// Whether `user` blocked or ignores `author`: nothing from them alerts.
pub async fn shuns(db: &sqlx::PgPool, user: Uuid, author: Uuid) -> bool {
    sqlx::query_as::<_, (bool,)>(
        "SELECT EXISTS (SELECT 1 FROM relationships WHERE user_id = $1 AND target_id = $2 AND kind = 'blocked')
             OR EXISTS (SELECT 1 FROM users WHERE id = $1 AND $2 = ANY(ignored_users))",
    ).bind(user).bind(author).fetch_one(db).await.map(|r| r.0).unwrap_or(false)
}

/// The icon number last sent to each user's iPhones, so reading only pushes when it changed.
static SENT_BADGES: OnceLock<Mutex<HashMap<Uuid, i64>>> = OnceLock::new();
/// Users with a badge update on its way (reads come in bursts: one update per burst).
static BADGE_DUE: OnceLock<Mutex<std::collections::HashSet<Uuid>>> = OnceLock::new();

/// After `user` reads something (on any device): bring the number on their iPhone's app icon up to date with a
/// silent, badge-only push, a few seconds later and only when it changed. Runs in the background.
pub fn sync_badge(state: &AppState, user: Uuid) {
    if let Ok(mut due) = BADGE_DUE.get_or_init(Default::default).lock() { if !due.insert(user) { return; } } else { return; }
    let st = state.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(3)).await;
        if let Ok(mut due) = BADGE_DUE.get_or_init(Default::default).lock() { due.remove(&user); }
        let Some(a) = apns(&st).await else { return };
        let tokens: Vec<(String,)> = sqlx::query_as("SELECT token FROM push_tokens WHERE user_id = $1 AND platform = 'ios'").bind(user).fetch_all(&st.db).await.unwrap_or_default();
        if tokens.is_empty() { return; }
        let n = badge_count(&st.db, user).await;
        {
            let Ok(mut sent) = SENT_BADGES.get_or_init(Default::default).lock() else { return };
            if sent.get(&user) == Some(&n) { return; }
            sent.insert(user, n);
        }
        for (token,) in tokens {
            if let Err((true, _)) = send_apns_badge(&a, &token, n).await { let _ = sqlx::query("DELETE FROM push_tokens WHERE token = $1").bind(&token).execute(&st.db).await; }
        }
    });
}

/// A push that only sets the app icon's number (no alert, no sound). Err((dead, why)) as in send_apns.
async fn send_apns_badge(a: &Apns, token: &str, badge: i64) -> Result<(), (bool, String)> {
    let jwt = apns_jwt(a).ok_or((false, "could not sign the APNs provider token".to_string()))?;
    let payload = json!({ "aps": { "badge": badge } });
    let hosts: Vec<String> = if a.endpoint.is_empty() { vec!["https://api.push.apple.com".into(), "https://api.sandbox.push.apple.com".into()] } else { vec![a.endpoint.clone()] };
    for (i, host) in hosts.iter().enumerate() {
        let resp = apns_client().post(format!("{host}/3/device/{token}"))
            .header("authorization", format!("bearer {jwt}"))
            .header("apns-topic", &a.topic).header("apns-push-type", "alert").header("apns-priority", "5")
            .json(&payload).send().await.map_err(|e| (false, format!("could not reach APNs: {e}")))?;
        let status = resp.status();
        if status.is_success() { return Ok(()); }
        let reason = resp.json::<serde_json::Value>().await.ok().and_then(|v| v.get("reason").and_then(|r| r.as_str()).map(String::from)).unwrap_or_default();
        if reason == "BadDeviceToken" && i + 1 < hosts.len() { continue; }
        let dead = status.as_u16() == 410 || matches!(reason.as_str(), "BadDeviceToken" | "Unregistered" | "DeviceTokenNotForTopic");
        return Err((dead, format!("APNs {}: {reason}", status.as_u16())));
    }
    Err((false, "APNs: no host left to try".into()))
}

/// Notify `users` (already filtered to offline, unmuted recipients) about a message.
pub async fn notify(state: &AppState, users: &[Uuid], title: &str, body: &str, data: serde_json::Value) {
    crate::webpush::notify(state, users, title, body, &data).await;
    let (f, a) = (fcm(state).await, apns(state).await);
    if (f.is_none() && a.is_none()) || users.is_empty() { return; }
    let rows: Vec<(String, String, Uuid)> = match sqlx::query_as("SELECT token, platform, user_id FROM push_tokens WHERE user_id = ANY($1)").bind(users).fetch_all(&state.db).await { Ok(r) => r, Err(_) => return };
    let mut badges: HashMap<Uuid, i64> = HashMap::new();
    for (token, platform, user) in rows {
        let sent = match (platform.as_str(), &a, &f) {
            ("ios", Some(a), _) => {
                let n = match badges.get(&user) { Some(n) => *n, None => { let n = badge_count(&state.db, user).await; badges.insert(user, n); n } };
                if let Ok(mut m) = SENT_BADGES.get_or_init(Default::default).lock() { m.insert(user, n); }
                send_apns(a, &token, title, body, &data, Some(n)).await
            }
            (_, _, Some(f)) => send_one(f, &token, title, body, &data).await,
            _ => continue,
        };
        if let Err((dead, _)) = sent {
            if dead { let _ = sqlx::query("DELETE FROM push_tokens WHERE token = $1").bind(&token).execute(&state.db).await; }
        } else {
            crate::metrics::METRICS.push_sent.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        }
    }
}

/// Message text as people read it, for push notifications and notification emails: user mentions by their name in the
/// server (or display name), role and channel mentions by name, custom emoji as `:name:`, timestamps as dates and
/// spoilers hidden. Unknown ids read as "@someone" / "#channel" rather than leaking the raw token.
pub async fn readable(state: &AppState, content: &str, guild_id: Option<Uuid>) -> String {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    let re = RE.get_or_init(|| regex::Regex::new(r"<@!?([0-9a-fA-F-]{36})>|<@&([0-9a-fA-F-]{36})>|<#([0-9a-fA-F-]{36})>|<a?:([\w~-]+):[0-9A-Za-z-]+>|<t:(-?\d+)(?::\w)?>|\|\|[\s\S]*?\|\|").expect("token regex"));
    let ids = |g: usize| -> Vec<Uuid> { re.captures_iter(content).filter_map(|c| c.get(g).and_then(|m| Uuid::parse_str(m.as_str()).ok())).collect() };
    let (users, roles, chans) = (ids(1), ids(2), ids(3));
    let mut names: HashMap<Uuid, String> = HashMap::new();
    if !users.is_empty() {
        let rows: Vec<(Uuid, String)> = sqlx::query_as(&format!("SELECT u.id, {} FROM users u LEFT JOIN guild_members m ON m.user_id = u.id AND m.guild_id = $2 WHERE u.id = ANY($1)", crate::routes::users::SHOWN_NAME_SQL))
            .bind(&users).bind(guild_id).fetch_all(&state.db).await.unwrap_or_default();
        names.extend(rows);
    }
    if !roles.is_empty() {
        let rows: Vec<(Uuid, String)> = sqlx::query_as("SELECT id, name FROM roles WHERE id = ANY($1)").bind(&roles).fetch_all(&state.db).await.unwrap_or_default();
        names.extend(rows);
    }
    if !chans.is_empty() {
        let rows: Vec<(Uuid, String)> = sqlx::query_as("SELECT id, name FROM channels WHERE id = ANY($1)").bind(&chans).fetch_all(&state.db).await.unwrap_or_default();
        names.extend(rows);
    }
    let name = |m: Option<regex::Match>| m.and_then(|m| Uuid::parse_str(m.as_str()).ok()).and_then(|id| names.get(&id).cloned());
    re.replace_all(content, |c: &regex::Captures| {
        if c.get(1).is_some() { format!("@{}", name(c.get(1)).unwrap_or_else(|| "someone".into())) }
        else if c.get(2).is_some() { format!("@{}", name(c.get(2)).unwrap_or_else(|| "role".into())) }
        else if c.get(3).is_some() { format!("#{}", name(c.get(3)).unwrap_or_else(|| "channel".into())) }
        else if let Some(e) = c.get(4) { format!(":{}:", e.as_str()) }
        else if let Some(t) = c.get(5) {
            t.as_str().parse::<i64>().ok().and_then(|s| chrono::DateTime::from_timestamp(s, 0)).map(|d| d.format("%Y-%m-%d %H:%M UTC").to_string()).unwrap_or_default()
        }
        else { "(spoiler)".into() }
    }).into_owned()
}

/// Settings → Notifications → Send test notification: push to every device the user registered, whether or not they
/// are online, and report what Apple or Google said about each (dead tokens are dropped as usual).
pub async fn test(state: &AppState, user: Uuid) -> serde_json::Value {
    let (f, a) = (fcm(state).await, apns(state).await);
    let rows: Vec<(String, String, chrono::DateTime<chrono::Utc>)> = sqlx::query_as("SELECT token, platform, seen_at FROM push_tokens WHERE user_id = $1 ORDER BY seen_at DESC")
        .bind(user).fetch_all(&state.db).await.unwrap_or_default();
    let mut out = Vec::new();
    for (token, platform, seen) in rows {
        let data = json!({ "test": "1" });
        let sent = match (platform.as_str(), &a, &f) {
            ("ios", Some(a), _) => Some(send_apns(a, &token, "Parley", "Test notification: push works on this device.", &data, None).await),
            ("ios", None, Some(f)) | ("android", _, Some(f)) | ("web", _, Some(f)) => Some(send_one(f, &token, "Parley", "Test notification: push works on this device.", &data).await),
            _ => None,
        };
        let (ok, error) = match sent {
            Some(Ok(())) => (true, None),
            Some(Err((dead, why))) => {
                if dead { let _ = sqlx::query("DELETE FROM push_tokens WHERE token = $1").bind(&token).execute(&state.db).await; }
                (false, Some(why))
            }
            None => (false, Some(if platform == "ios" { "APNs isn't set up on this server".to_string() } else { "Firebase isn't set up on this server".to_string() })),
        };
        out.push(json!({ "platform": platform, "token_end": token.chars().rev().take(6).collect::<String>().chars().rev().collect::<String>(), "seen_at": seen, "ok": ok, "error": error }));
    }
    json!({ "push_enabled": f.is_some() || a.is_some(), "devices": out })
}

/// After a message is created: push to DM recipients and mentioned members who have no socket open and have not
/// muted the channel, its category (or a thread's parent channel) or the server. Runs in the background; never blocks the request.
pub fn after_message(state: AppState, msg: crate::models::Message, channel: crate::models::Channel) {
    tokio::spawn(async move {
        let push_on = enabled(&state).await || crate::webpush::any(&state).await;
        let mail_on = crate::mail::enabled(&state.config);
        if !push_on && !mail_on { return; }
        let online = crate::ws::bus::online_users(&state.db).await;
        let candidates: Vec<Uuid> = if channel.guild_id.is_none() {
            // Message requests (and ones filed as spam) wait quietly until accepted, as in the app.
            sqlx::query_as::<_, (Uuid,)>("SELECT user_id FROM channel_members WHERE channel_id = $1 AND user_id <> $2 AND request_state = 'accepted'").bind(channel.id).bind(msg.author.id).fetch_all(&state.db).await.unwrap_or_default().into_iter().map(|r| r.0).collect()
        } else {
            // Only people who can read the channel. A mention of someone who cannot view it, or who does not meet
            // its minimum age, must not hand them the message in a notification.
            let mut ch = [channel.clone()];
            let _ = crate::perms::attach_overwrites(&state.db, &mut ch).await;
            let readers: std::collections::HashSet<Uuid> = match crate::routes::channels::target_for(&state.db, &ch[0]).await {
                Ok(crate::ws::hub::Target::Users(v)) => v.into_iter().collect(),
                _ => Default::default(),
            };
            msg.mentions.iter().copied().filter(|u| *u != msg.author.id && readers.contains(u)).collect()
        };
        let mut targets: Vec<Uuid> = Vec::new();   // push: offline, or online but idle past their timeout
        let mut mail_to: Vec<Uuid> = Vec::new();   // email: offline, opted in, not mailed in the last hour
        // The channel and everything above it (a thread's channel, its category) and the server, for "mobile push off".
        let above: Vec<Uuid> = sqlx::query_as::<_, (Uuid,)>(
            "WITH RECURSIVE up(id, parent, guild, depth) AS (SELECT id, parent_id, guild_id, 0 FROM channels WHERE id = $1
               UNION ALL SELECT p.id, p.parent_id, p.guild_id, up.depth + 1 FROM up JOIN channels p ON p.id = up.parent WHERE up.depth < 8)
             SELECT id FROM up UNION SELECT guild FROM up WHERE guild IS NOT NULL",
        ).bind(channel.id).fetch_all(&state.db).await.unwrap_or_default().into_iter().map(|r| r.0).collect();
        for u in candidates {
            // Muted here or anywhere above (a thread's channel, its category, the server), or set to Nothing.
            if silenced(&state.db, u, &[channel.id]).await.contains(&channel.id) { continue; }
            // Blocking or ignoring the author: no push or email.
            if shuns(&state.db, u, msg.author.id).await { continue; }
            // Mobile push turned off for this server or channel: email may still go, push doesn't.
            let no_push: Option<(bool,)> = sqlx::query_as("SELECT true FROM notification_settings WHERE user_id = $1 AND target_id = ANY($2) AND NOT mobile_push LIMIT 1")
                .bind(u).bind(&above).fetch_optional(&state.db).await.unwrap_or(None);
            if online.contains(&u) {
                if no_push.is_some() { continue; }
                // Online somewhere: push only once they have been idle longer than their inactive timeout.
                let idle: Option<(bool,)> = sqlx::query_as(
                    "SELECT COALESCE(active_at, now()) < now() - make_interval(mins => COALESCE((notif_prefs->>'push_timeout_min')::int, 10)) FROM users WHERE id = $1",
                ).bind(u).fetch_optional(&state.db).await.unwrap_or(None);
                if idle.map(|x| x.0).unwrap_or(false) { targets.push(u); }
                continue;
            }
            if no_push.is_none() { targets.push(u); }
            if mail_on {
                let wants: Option<(bool,)> = sqlx::query_as(
                    "SELECT COALESCE((notif_prefs->>'email_dms')::bool, true) AND (notify_mailed_at IS NULL OR notify_mailed_at < now() - interval '1 hour') FROM users WHERE id = $1",
                ).bind(u).fetch_optional(&state.db).await.unwrap_or(None);
                if wants.map(|x| x.0).unwrap_or(false) { mail_to.push(u); }
            }
        }
        // The author as each recipient sees them: server nickname, else that recipient's friend nickname, else display name
        // (webhook posts keep the name they were sent with). One lookup for the author, one for everyone's friend nicknames.
        let (base, server_nick) = if msg.webhook_id.is_some() { (msg.author.display_name.clone(), true) } else {
            let r: Option<(Option<String>, String)> = sqlx::query_as("SELECT NULLIF(m.nickname, ''), COALESCE(NULLIF(u.display_name, ''), u.username) FROM users u LEFT JOIN guild_members m ON m.user_id = u.id AND m.guild_id = $2 WHERE u.id = $1")
                .bind(msg.author.id).bind(channel.guild_id).fetch_optional(&state.db).await.unwrap_or(None);
            match r { Some((Some(n), _)) => (n, true), Some((None, d)) => (d, false), None => (msg.author.display_name.clone(), false) }
        };
        let friend: HashMap<Uuid, String> = if server_nick { HashMap::new() } else {
            let all: Vec<Uuid> = targets.iter().chain(&mail_to).copied().collect();
            sqlx::query_as("SELECT user_id, nickname FROM user_notes WHERE target_id = $1 AND user_id = ANY($2) AND nickname <> ''")
                .bind(msg.author.id).bind(&all).fetch_all(&state.db).await.unwrap_or_default().into_iter().collect()
        };
        let author_for = |u: Uuid| friend.get(&u).cloned().unwrap_or_else(|| base.clone());
        if !mail_to.is_empty() {
            let where_ = if let Some(gid) = channel.guild_id {
                let g: Option<(String,)> = sqlx::query_as("SELECT name FROM guilds WHERE id = $1").bind(gid).fetch_optional(&state.db).await.unwrap_or(None);
                format!("#{} in {}", channel.name, g.map(|x| x.0).unwrap_or_default())
            } else { "a direct message".to_string() };
            let snippet: String = if msg.content.is_empty() { "(an attachment)".into() } else { readable(&state, &msg.content, channel.guild_id).await.chars().take(200).collect() };
            for u in &mail_to {
                if let Ok((email,)) = sqlx::query_as::<_, (String,)>("UPDATE users SET notify_mailed_at = now() WHERE id = $1 RETURNING email").bind(u).fetch_one(&state.db).await {
                    let author = author_for(*u);
                    let body = format!("{} sent you a message in {}:\n\n{}\n\nOpen Parley: {}\n\nYou get at most one of these an hour while you are away. Turn them off in Settings → Notifications.", author, where_, snippet, state.config.app_url);
                    let _ = crate::mail::send(&state, &email, &format!("New message from {author}"), &body).await;
                }
            }
        }
        if !push_on || targets.is_empty() { return; }
        let where_ = if let Some(gid) = channel.guild_id {
            let g: Option<(String,)> = sqlx::query_as("SELECT name FROM guilds WHERE id = $1").bind(gid).fetch_optional(&state.db).await.unwrap_or(None);
            format!("#{} · {}", channel.name, g.map(|x| x.0).unwrap_or_default())
        } else { "Direct message".to_string() };
        let body = if msg.content.is_empty() { if msg.attachments.is_empty() { "Sent a message".to_string() } else { "Sent an attachment".to_string() } } else { readable(&state, &msg.content, channel.guild_id).await.chars().take(160).collect() };
        let data = json!({ "channel_id": channel.id, "guild_id": channel.guild_id, "message_id": msg.id });
        // One push batch per distinct author name (most recipients share the base one).
        let mut by_name: HashMap<String, Vec<Uuid>> = HashMap::new();
        for u in &targets { by_name.entry(author_for(*u)).or_default().push(*u); }
        for (name, users) in by_name {
            notify(&state, &users, &format!("{name} ({where_})"), &body, data.clone()).await;
        }
    });
}
