//! Instance admins viewing a server read-only without joining it.
//!
//! - `POST /admin/guilds/:id/observe {note?}` starts a session (or extends one that is running) for
//!   `OBSERVE_MINUTES`. It returns what the client needs to show the server, and tells the admin's other sockets
//!   (`OBSERVE_START`) to start receiving the server's events.
//! - `DELETE /admin/guilds/:id/observe` ends it (`OBSERVE_END`). Sessions that run out are ended by `expire_loop`.
//! - `GET /admin/observations` lists the caller's running sessions, so a reloaded client can pick them up again.
//!
//! An observer is never a member: there's no `guild_members` row, so the server's member list, counts, presence,
//! typing, read states, mentions and its own audit log never show them. `perms::GuildCtx::observers` adds them to
//! the audience for channel content (every channel, private ones included). The GET handlers that use
//! `guilds::require_member_or_observer` or `channels::require_channel_read` let them read. Every other route still
//! sees a non-member, so an observer can't post, react, join voice, ack or do anything else that would show.
//!
//! DMs and group chats work the same way (`/admin/channels/:id/observe`, events `OBSERVE_START`/`OBSERVE_END` with a
//! `channel_id`): the observer is never a `channel_members` row, `channels::target_for` adds them to the conversation's
//! live audience, and `channels::require_channel_read` lets them read its history. Nobody in it is told.
//!
//! Every start, extension, end and channel read goes straight into the append-only `admin_access_log`. It doesn't go
//! through `audit::record`, because that also sends instance event notifications to channels and webhooks.

use crate::{
    auth::AuthUser,
    error::{AppError, AppResult},
    models::{Channel, Guild},
    perms,
    routes::{guilds::GUILD_COLS, users::require_admin},
    state::AppState,
};
use axum::{
    extract::{Path, State},
    routing::get,
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

/// How long a session lasts from its start or its latest extension.
pub const OBSERVE_MINUTES: i64 = 120;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/admin/guilds/:id/observe", get(current).post(start).delete(stop))
        .route("/admin/channels/:id/observe", get(current_dm).post(start_dm).delete(stop_dm))
        .route("/admin/observations", get(mine))
}

/// Writes one row to the append-only access log. Never fails the request; a logging error is traced.
async fn log(state: &AppState, actor: Uuid, action: &str, kind: &str, target: Uuid, details: Value, note: &str) {
    let roles = crate::routes::admin_access::access(state, actor).await.map(|a| a.roles).unwrap_or_default();
    let (ip, ua) = crate::audit::client();
    if let Err(e) = sqlx::query(
        "INSERT INTO admin_access_log (id, actor_id, actor_roles, action, filters, justification, target_kind, target_ids, ip, user_agent) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    )
    .bind(Uuid::now_v7()).bind(actor).bind(&roles).bind(action).bind(details).bind(note).bind(kind).bind(vec![target]).bind(ip).bind(ua)
    .execute(&state.db)
    .await
    {
        tracing::error!(error = %e, action, "failed to write observation log row");
    }
}

/// An observer read a channel's messages (`channels::list_messages`).
pub async fn log_read(state: &AppState, actor: Uuid, c: &Channel) {
    let action = if c.guild_id.is_some() { "server.observe.read" } else { "conversation.observe.read" };
    log(state, actor, action, "channel", c.id, json!({ "guild_id": c.guild_id, "channel_id": c.id }), "").await;
}

#[derive(Deserialize, Default)]
struct StartReq { #[serde(default)] note: String }

/// Starts or extends a session and returns the server as the client shows it: every channel, roles, expressions and
/// who is in voice.
async fn start(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<Uuid>, body: Option<Json<StartReq>>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    let note: String = body.map(|b| b.0.note).unwrap_or_default().trim().chars().take(1000).collect();
    let guild = sqlx::query_as::<_, Guild>(&format!("SELECT {GUILD_COLS} FROM guilds WHERE id = $1 AND state = 'active'"))
        .bind(id).fetch_optional(&state.db).await?
        .ok_or_else(|| AppError::NotFound("Server not found".into()))?;
    let (member,): (bool,) = sqlx::query_as("SELECT EXISTS (SELECT 1 FROM guild_members WHERE guild_id = $1 AND user_id = $2)").bind(id).bind(uid).fetch_one(&state.db).await?;
    if member { return Err(AppError::BadRequest("You're a member of this server; open it from your server list".into())) }

    let expires_at = Utc::now() + chrono::Duration::minutes(OBSERVE_MINUTES);
    let extended: Option<(Uuid,)> = sqlx::query_as(
        "UPDATE admin_observations SET expires_at = $3 WHERE admin_id = $1 AND guild_id = $2 AND ended_at IS NULL AND expires_at > now() RETURNING id",
    ).bind(uid).bind(id).bind(expires_at).fetch_optional(&state.db).await?;
    let action = if extended.is_some() { "server.observe.extend" } else {
        sqlx::query("INSERT INTO admin_observations (id, admin_id, guild_id, note, expires_at) VALUES ($1, $2, $3, $4, $5)")
            .bind(Uuid::now_v7()).bind(uid).bind(id).bind(&note).bind(expires_at).execute(&state.db).await?;
        "server.observe.start"
    };
    log(&state, uid, action, "guild", id, json!({ "expires_at": expires_at }), &note).await;
    // Every socket of this admin starts receiving the server's events (see ws::handler::track_membership).
    state.hub.emit_users(vec![uid], "OBSERVE_START", json!({ "guild_id": id, "expires_at": expires_at }));
    Ok(Json(snapshot(&state, guild, expires_at).await?))
}

/// A running session's server, for a client that reloaded (READY lists `observing`). Doesn't extend it.
async fn current(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    let Some((_, expires_at)) = live_for(&state.db, uid).await.into_iter().find(|r| r.0 == id) else {
        return Err(AppError::NotFound("You aren't observing this server".into()));
    };
    let guild = sqlx::query_as::<_, Guild>(&format!("SELECT {GUILD_COLS} FROM guilds WHERE id = $1 AND state = 'active'"))
        .bind(id).fetch_optional(&state.db).await?
        .ok_or_else(|| AppError::NotFound("Server not found".into()))?;
    Ok(Json(snapshot(&state, guild, expires_at).await?))
}

async fn snapshot(state: &AppState, guild: Guild, expires_at: DateTime<Utc>) -> AppResult<Value> {
    let id = guild.id;
    let channels = perms::guild_channels(&state.db, id).await?;
    let roles = perms::list_roles(&state.db, id).await?;
    let emojis = crate::routes::expressions::emojis_for_guilds(&state.db, &[id]).await?;
    let stickers = crate::routes::expressions::stickers_for_guilds(&state.db, &[id]).await?;
    let voice_states = state.hub.voice_states_for_guilds(&[id]);
    Ok(json!({
        "guild_id": id, "expires_at": expires_at,
        "guild": guild, "channels": channels, "roles": roles, "emojis": emojis, "stickers": stickers, "voice_states": voice_states,
    }))
}

async fn stop(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    let ended = sqlx::query("UPDATE admin_observations SET ended_at = now() WHERE admin_id = $1 AND guild_id = $2 AND ended_at IS NULL")
        .bind(uid).bind(id).execute(&state.db).await?.rows_affected();
    if ended > 0 { log(&state, uid, "server.observe.end", "guild", id, json!({}), "").await; }
    state.hub.emit_users(vec![uid], "OBSERVE_END", json!({ "guild_id": id }));
    Ok(Json(json!({ "ok": true })))
}

/// Guilds this admin is observing right now, with when each session runs out.
pub async fn live_for(db: &sqlx::PgPool, uid: Uuid) -> Vec<(Uuid, DateTime<Utc>)> {
    sqlx::query_as("SELECT o.guild_id, o.expires_at FROM admin_observations o JOIN guilds g ON g.id = o.guild_id AND g.state = 'active'
                    WHERE o.admin_id = $1 AND o.ended_at IS NULL AND o.expires_at > now()")
        .bind(uid).fetch_all(db).await.unwrap_or_default()
}

async fn mine(State(state): State<AppState>, AuthUser(uid): AuthUser) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    Ok(Json(json!(entries(&state.db, uid).await)))
}

/// Every running session of this admin, as READY and `GET /admin/observations` list them.
pub async fn entries(db: &sqlx::PgPool, uid: Uuid) -> Vec<Value> {
    live_for(db, uid).await.into_iter().map(|(g, e)| json!({ "guild_id": g, "expires_at": e }))
        .chain(live_dms_for(db, uid).await.into_iter().map(|(c, e)| json!({ "channel_id": c, "expires_at": e })))
        .collect()
}

/// DMs and group chats this admin is observing right now, with when each session runs out.
pub async fn live_dms_for(db: &sqlx::PgPool, uid: Uuid) -> Vec<(Uuid, DateTime<Utc>)> {
    sqlx::query_as("SELECT channel_id, expires_at FROM admin_observations WHERE admin_id = $1 AND channel_id IS NOT NULL AND ended_at IS NULL AND expires_at > now()")
        .bind(uid).fetch_all(db).await.unwrap_or_default()
}

/// Admins observing this DM or group chat right now (added to its live audience by `channels::target_for`).
pub async fn dm_observers(db: &sqlx::PgPool, channel_id: Uuid) -> Vec<Uuid> {
    sqlx::query_as::<_, (Uuid,)>("SELECT admin_id FROM admin_observations WHERE channel_id = $1 AND ended_at IS NULL AND expires_at > now()")
        .bind(channel_id).fetch_all(db).await.map(|r| r.into_iter().map(|x| x.0).collect()).unwrap_or_default()
}

pub async fn is_observing_dm(db: &sqlx::PgPool, channel_id: Uuid, uid: Uuid) -> AppResult<bool> {
    Ok(sqlx::query_as::<_, (bool,)>("SELECT EXISTS (SELECT 1 FROM admin_observations WHERE channel_id = $1 AND admin_id = $2 AND ended_at IS NULL AND expires_at > now())")
        .bind(channel_id).bind(uid).fetch_one(db).await?.0)
}

/// A DM or group chat (not a server channel), or 404.
async fn conversation(state: &AppState, id: Uuid) -> AppResult<()> {
    let row: Option<(Option<Uuid>,)> = sqlx::query_as("SELECT guild_id FROM channels WHERE id = $1").bind(id).fetch_optional(&state.db).await?;
    match row {
        Some((None,)) => Ok(()),
        Some((Some(_),)) => Err(AppError::BadRequest("That's a server channel; observe the server instead".into())),
        None => Err(AppError::NotFound("Conversation not found".into())),
    }
}

/// The conversation as the client lists it: every member is a recipient, since the observer isn't one.
async fn dm_snapshot(state: &AppState, id: Uuid, uid: Uuid, expires_at: DateTime<Utc>) -> AppResult<Value> {
    let channel = crate::routes::dms::dm_view(&state.db, id, uid).await?;
    Ok(json!({ "channel_id": id, "expires_at": expires_at, "channel": channel }))
}

/// Starts or extends observing a DM or group chat.
async fn start_dm(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<Uuid>, body: Option<Json<StartReq>>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    conversation(&state, id).await?;
    let note: String = body.map(|b| b.0.note).unwrap_or_default().trim().chars().take(1000).collect();
    let (member,): (bool,) = sqlx::query_as("SELECT EXISTS (SELECT 1 FROM channel_members WHERE channel_id = $1 AND user_id = $2)").bind(id).bind(uid).fetch_one(&state.db).await?;
    if member { return Err(AppError::BadRequest("You're in this conversation; open it from your list".into())) }
    let expires_at = Utc::now() + chrono::Duration::minutes(OBSERVE_MINUTES);
    let extended: Option<(Uuid,)> = sqlx::query_as(
        "UPDATE admin_observations SET expires_at = $3 WHERE admin_id = $1 AND channel_id = $2 AND ended_at IS NULL AND expires_at > now() RETURNING id",
    ).bind(uid).bind(id).bind(expires_at).fetch_optional(&state.db).await?;
    let action = if extended.is_some() { "conversation.observe.extend" } else {
        sqlx::query("INSERT INTO admin_observations (id, admin_id, channel_id, note, expires_at) VALUES ($1, $2, $3, $4, $5)")
            .bind(Uuid::now_v7()).bind(uid).bind(id).bind(&note).bind(expires_at).execute(&state.db).await?;
        "conversation.observe.start"
    };
    log(&state, uid, action, "channel", id, json!({ "expires_at": expires_at }), &note).await;
    state.hub.emit_users(vec![uid], "OBSERVE_START", json!({ "channel_id": id, "expires_at": expires_at }));
    Ok(Json(dm_snapshot(&state, id, uid, expires_at).await?))
}

/// A running session's conversation, for a client that reloaded. Doesn't extend it.
async fn current_dm(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    let Some((_, expires_at)) = live_dms_for(&state.db, uid).await.into_iter().find(|r| r.0 == id) else {
        return Err(AppError::NotFound("You aren't observing this conversation".into()));
    };
    Ok(Json(dm_snapshot(&state, id, uid, expires_at).await?))
}

async fn stop_dm(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    let ended = sqlx::query("UPDATE admin_observations SET ended_at = now() WHERE admin_id = $1 AND channel_id = $2 AND ended_at IS NULL")
        .bind(uid).bind(id).execute(&state.db).await?.rows_affected();
    if ended > 0 { log(&state, uid, "conversation.observe.end", "channel", id, json!({}), "").await; }
    state.hub.emit_users(vec![uid], "OBSERVE_END", json!({ "channel_id": id }));
    Ok(Json(json!({ "ok": true })))
}

/// Every minute: end sessions that have run out, and tell their admins' sockets to stop receiving the server's events.
pub async fn expire_loop(state: AppState) {
    let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
    loop {
        tick.tick().await;
        let rows: Vec<(Uuid, Option<Uuid>, Option<Uuid>)> = match sqlx::query_as(
            "UPDATE admin_observations SET ended_at = expires_at WHERE ended_at IS NULL AND expires_at <= now() RETURNING admin_id, guild_id, channel_id",
        ).fetch_all(&state.db).await {
            Ok(r) => r,
            Err(e) => { tracing::warn!(error = %e, "observation expiry failed"); continue }
        };
        for (admin, guild, channel) in rows {
            match (guild, channel) {
                (Some(g), _) => {
                    log(&state, admin, "server.observe.expire", "guild", g, json!({}), "").await;
                    state.hub.emit_users(vec![admin], "OBSERVE_END", json!({ "guild_id": g }));
                }
                (None, Some(c)) => {
                    log(&state, admin, "conversation.observe.expire", "channel", c, json!({}), "").await;
                    state.hub.emit_users(vec![admin], "OBSERVE_END", json!({ "channel_id": c }));
                }
                _ => {}
            }
        }
    }
}
