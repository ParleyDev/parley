//! Deleting everything one person wrote in one place: a server (every channel, thread and forum post in it) or a
//! conversation (a DM or a group chat).
//!
//! - `GET /users/@me/messages/count?guild_id=|channel_id=` and `POST /users/@me/messages/delete {guild_id|channel_id}`:
//!   anyone, for their own messages. Membership isn't required, so people who left a server or a group can still clean up
//!   after themselves; the `author_id` filter is the whole authorization.
//! - `GET /admin/users/:id/message-places`: where someone has written (servers, DMs and group chats) and, in each
//!   conversation, how many messages every participant wrote there. Any instance admin; every look is logged.
//! - `POST /admin/users/:id/messages/delete {guild_id|channel_id}`: any instance admin, for anyone's messages, the other
//!   side of a DM included. Recorded in the audit log.
//!
//! Open clients hear about the newest `EMIT_PER_CHANNEL` deletions in each channel (`MESSAGE_DELETE_BULK`); older ones
//! aren't loaded anywhere and simply aren't there on the next fetch.

use crate::{
    audit,
    auth::AuthUser,
    error::{AppError, AppResult},
    models::Channel,
    routes::{admin_access, channels::target_for, guilds::CHANNEL_COLS, users::require_admin},
    state::AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::HeaderMap,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use uuid::Uuid;

/// Deleted ids sent to open clients per channel (newest first), in events of `EMIT_CHUNK`.
const EMIT_PER_CHANNEL: usize = 2000;
const EMIT_CHUNK: usize = 500;
/// Rows per DELETE statement, so a very large cleanup doesn't hold one huge transaction.
const DELETE_BATCH: usize = 5000;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/users/@me/messages/count", get(my_count))
        .route("/users/@me/messages/delete", post(my_delete))
        .route("/admin/users/:id/message-places", get(places))
        .route("/admin/users/:id/messages/delete", post(admin_delete))
}

#[derive(Deserialize, Default, Clone, Copy)]
pub struct ScopeReq {
    guild_id: Option<Uuid>,
    channel_id: Option<Uuid>,
}

/// Where to delete: a whole server, or one DM or group chat.
#[derive(Clone, Copy, Debug)]
pub enum Scope { Guild(Uuid), Conversation(Uuid) }

impl Scope {
    fn ids(self) -> (Option<Uuid>, Option<Uuid>) {
        match self { Scope::Guild(g) => (Some(g), None), Scope::Conversation(c) => (None, Some(c)) }
    }
    fn details(self) -> Value {
        match self { Scope::Guild(g) => json!({ "guild_id": g }), Scope::Conversation(c) => json!({ "channel_id": c }) }
    }
}

/// Exactly one of `guild_id` or `channel_id`; a channel must be a DM or group chat (server channels go by server).
async fn scope(state: &AppState, req: ScopeReq) -> AppResult<Scope> {
    match (req.guild_id, req.channel_id) {
        (Some(g), None) => {
            let (exists,): (bool,) = sqlx::query_as("SELECT EXISTS (SELECT 1 FROM guilds WHERE id = $1)").bind(g).fetch_one(&state.db).await?;
            if !exists { return Err(AppError::NotFound("Server not found".into())) }
            Ok(Scope::Guild(g))
        }
        (None, Some(c)) => {
            let row: Option<(Option<Uuid>,)> = sqlx::query_as("SELECT guild_id FROM channels WHERE id = $1").bind(c).fetch_optional(&state.db).await?;
            match row {
                None => Err(AppError::NotFound("Conversation not found".into())),
                Some((Some(_),)) => Err(AppError::BadRequest("That's a server channel; delete by server instead".into())),
                Some((None,)) => Ok(Scope::Conversation(c)),
            }
        }
        _ => Err(AppError::BadRequest("Give a guild_id or a channel_id".into())),
    }
}

const IN_SCOPE: &str = "FROM messages m JOIN channels c ON c.id = m.channel_id
                        WHERE m.author_id = $1 AND (c.guild_id = $2 OR c.id = $3)";

pub async fn count(state: &AppState, author: Uuid, s: Scope) -> AppResult<i64> {
    let (g, c) = s.ids();
    let (n,): (i64,) = sqlx::query_as(&format!("SELECT COUNT(*) {IN_SCOPE}")).bind(author).bind(g).bind(c).fetch_one(&state.db).await?;
    Ok(n)
}

/// Deletes every message `author` wrote in `s`, with their attachments' files, and tells open clients.
pub async fn delete_by_author(state: &AppState, author: Uuid, s: Scope) -> AppResult<u64> {
    let (g, c) = s.ids();
    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(&format!("SELECT m.id, m.channel_id {IN_SCOPE} ORDER BY m.id DESC")).bind(author).bind(g).bind(c).fetch_all(&state.db).await?;
    if rows.is_empty() { return Ok(0) }
    let mut deleted = 0u64;
    let mut gone: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for batch in rows.chunks(DELETE_BATCH) {
        let ids: Vec<Uuid> = batch.iter().map(|r| r.0).collect();
        let files: Vec<(Uuid,)> = sqlx::query_as("SELECT id FROM attachments WHERE message_id = ANY($1)").bind(&ids).fetch_all(&state.db).await?;
        // `author_id` again, so a row that changed hands in between (it can't today) is never caught.
        let done: Vec<(Uuid, Uuid)> = sqlx::query_as("DELETE FROM messages WHERE id = ANY($1) AND author_id = $2 RETURNING id, channel_id")
            .bind(&ids).bind(author).fetch_all(&state.db).await?;
        deleted += done.len() as u64;
        for (fid,) in files {
            for name in [fid.to_string(), format!("{fid}.thumb"), format!("{fid}.viz")] {
                let _ = tokio::fs::remove_file(state.config.upload_dir.join(name)).await;
            }
        }
        for (mid, cid) in done { gone.entry(cid).or_default().push(mid); }
    }
    for (cid, mut mids) in gone {
        let Ok(ch) = sqlx::query_as::<_, Channel>(&format!("SELECT {CHANNEL_COLS} FROM channels WHERE id = $1")).bind(cid).fetch_one(&state.db).await else { continue };
        let target = target_for(&state.db, &ch).await?;
        mids.sort_unstable_by(|a, b| b.cmp(a));
        mids.truncate(EMIT_PER_CHANNEL);
        for chunk in mids.chunks(EMIT_CHUNK) {
            state.hub.emit(target.clone(), "MESSAGE_DELETE_BULK", json!({ "ids": chunk, "channel_id": cid, "guild_id": ch.guild_id }));
        }
    }
    Ok(deleted)
}

async fn my_count(State(state): State<AppState>, AuthUser(uid): AuthUser, Query(req): Query<ScopeReq>) -> AppResult<Json<Value>> {
    let s = scope(&state, req).await?;
    Ok(Json(json!({ "count": count(&state, uid, s).await? })))
}

async fn my_delete(State(state): State<AppState>, AuthUser(uid): AuthUser, Json(req): Json<ScopeReq>) -> AppResult<Json<Value>> {
    let s = scope(&state, req).await?;
    Ok(Json(json!({ "deleted": delete_by_author(&state, uid, s).await? })))
}

async fn admin_delete(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<Uuid>, Json(req): Json<ScopeReq>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    let s = scope(&state, req).await?;
    let deleted = delete_by_author(&state, id, s).await?;
    let mut details = s.details();
    details["deleted"] = json!(deleted);
    audit::record(&state, uid, "user.delete_messages", "user", Some(id), &audit::username(&state, id).await, details).await;
    Ok(Json(json!({ "deleted": deleted })))
}

fn person(u: &(Uuid, String, String, Option<String>), count: i64) -> Value {
    json!({ "id": u.0, "username": u.1, "display_name": u.2, "avatar_url": u.3, "count": count })
}

/// Servers this person wrote in (with their count), and every DM or group chat they're in or wrote in, with each
/// participant's count there. Names and counts only, never content.
async fn places(State(state): State<AppState>, AuthUser(uid): AuthUser, headers: HeaderMap, Path(id): Path<Uuid>) -> AppResult<Json<Value>> {
    require_admin(&state, uid).await?;
    let roles = admin_access::access(&state, uid).await.map(|a| a.roles).unwrap_or_default();
    let servers: Vec<(Uuid, String, Option<String>, i64)> = sqlx::query_as(
        "SELECT g.id, g.name, g.icon_url, COUNT(*) FROM messages m JOIN channels c ON c.id = m.channel_id JOIN guilds g ON g.id = c.guild_id
         WHERE m.author_id = $1 GROUP BY g.id ORDER BY COUNT(*) DESC LIMIT 200",
    ).bind(id).fetch_all(&state.db).await?;

    let convs: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT c.id, c.kind, c.name FROM channels c
         WHERE c.guild_id IS NULL AND (EXISTS (SELECT 1 FROM channel_members x WHERE x.channel_id = c.id AND x.user_id = $1)
                                       OR EXISTS (SELECT 1 FROM messages m WHERE m.channel_id = c.id AND m.author_id = $1))
         ORDER BY c.id DESC LIMIT 200",
    ).bind(id).fetch_all(&state.db).await?;
    let cids: Vec<Uuid> = convs.iter().map(|c| c.0).collect();
    let counts: Vec<(Uuid, Uuid, i64)> = sqlx::query_as("SELECT channel_id, author_id, COUNT(*) FROM messages WHERE channel_id = ANY($1) GROUP BY 1, 2")
        .bind(&cids).fetch_all(&state.db).await?;
    let members: Vec<(Uuid, Uuid)> = sqlx::query_as("SELECT channel_id, user_id FROM channel_members WHERE channel_id = ANY($1)").bind(&cids).fetch_all(&state.db).await?;
    // Everyone in each conversation: current members and anyone who wrote there (people who left keep their messages).
    let mut people: BTreeMap<Uuid, BTreeMap<Uuid, i64>> = BTreeMap::new();
    for (c, u) in &members { people.entry(*c).or_default().entry(*u).or_insert(0); }
    for (c, u, n) in &counts { *people.entry(*c).or_default().entry(*u).or_insert(0) = *n; }
    let uids: Vec<Uuid> = people.values().flat_map(|m| m.keys().copied()).collect::<BTreeSet<_>>().into_iter().collect();
    let users: HashMap<Uuid, (Uuid, String, String, Option<String>)> =
        sqlx::query_as::<_, (Uuid, String, String, Option<String>)>("SELECT id, username, display_name, avatar_url FROM users WHERE id = ANY($1)")
            .bind(&uids).fetch_all(&state.db).await?.into_iter().map(|u| (u.0, u)).collect();
    let conversations: Vec<Value> = convs.iter().map(|(cid, kind, name)| {
        let mut ps: Vec<(i64, Value)> = people.get(cid).into_iter().flatten()
            .filter_map(|(u, n)| users.get(u).map(|row| (*n, person(row, *n)))).collect();
        // The person whose page this is first, then the most active.
        ps.sort_by_key(|(n, v)| (v["id"] != json!(id), -n));
        json!({ "id": cid, "kind": kind, "name": name, "participants": ps.into_iter().map(|p| p.1).collect::<Vec<_>>() })
    }).collect();

    admin_access::log(&state, uid, &roles, &headers, admin_access::Entry { action: "user.message_places", query: "", filters: json!({}), justification: "", targets: &[id] }).await?;
    Ok(Json(json!({
        "servers": servers.into_iter().map(|(g, name, icon, n)| json!({ "id": g, "name": name, "icon_url": icon, "count": n })).collect::<Vec<_>>(),
        "conversations": conversations,
    })))
}
