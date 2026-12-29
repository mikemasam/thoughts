// Each connected network tab owns its database session. Never reconnect a lost
// session mid-query: the caller may have an open transaction or changed schema.
use crate::{
    Reply, auth,
    connections::Profile,
    error,
    network::{self, Database},
};
use axum::http::HeaderMap;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::Mutex as AsyncMutex;

#[derive(Clone, Default)]
pub struct Editors(Arc<Mutex<HashMap<String, Arc<Editor>>>>);

pub struct Editor {
    session: Vec<u8>,
    server: i64,
    pub database: String,
    pub socket: AsyncMutex<Option<(Database, bool)>>,
    last_used: Mutex<Instant>,
}

pub fn disconnected() -> Reply {
    error(
        503,
        "Database connection disconnected. Reconnect and verify any pending transaction.",
    )
}

impl Editors {
    pub fn new() -> Self {
        let editors = Self::default();
        let weak = Arc::downgrade(&editors.0);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                let Some(entries) = weak.upgrade() else { break };
                entries.lock().unwrap().retain(|_, tab| {
                    Arc::strong_count(tab) > 1
                        || tab.last_used.lock().unwrap().elapsed() < Duration::from_secs(3600)
                });
            }
        });
        editors
    }

    pub fn logout(&self, session: &[u8]) {
        self.0
            .lock()
            .unwrap()
            .retain(|_, tab| tab.session != session);
    }

    pub fn invalidate(&self, server: i64) {
        self.0.lock().unwrap().retain(|_, tab| tab.server != server);
    }

    pub fn get(
        &self,
        headers: &HeaderMap,
        server: i64,
        id: Option<&str>,
        database: Option<&str>,
    ) -> Result<Arc<Editor>, Reply> {
        let session = auth::token_hash(headers).map_err(|_| disconnected())?;
        let entries = self.0.lock().unwrap();
        let tab = entries
            .get(id.ok_or_else(disconnected)?)
            .filter(|tab| tab.session == session && tab.server == server)
            .filter(|tab| database.is_none_or(|name| name.is_empty() || name == tab.database))
            .ok_or_else(disconnected)?;
        *tab.last_used.lock().unwrap() = Instant::now();
        Ok(tab.clone())
    }

    pub async fn connect(
        &self,
        headers: &HeaderMap,
        server: i64,
        id: Option<&str>,
        renew: bool,
        profile: &Profile,
        database: &str,
    ) -> Result<String, Reply> {
        if let Some(id) = id
            && let Ok(tab) = self.get(headers, server, Some(id), None)
        {
            if !renew
                && tab.database == database
                && tab
                    .socket
                    .lock()
                    .await
                    .as_ref()
                    .is_some_and(|(_, mode)| *mode == profile.read_only)
            {
                return Ok(id.to_string());
            }
            self.0.lock().unwrap().remove(id);
        }
        let session = auth::token_hash(headers).map_err(|_| disconnected())?;
        let db = network::open(profile, database)
            .await
            .map_err(|msg| error(503, &msg))?;
        let id = uuid::Uuid::new_v4().to_string();
        let tab = Editor {
            session,
            server,
            database: database.to_owned(),
            socket: AsyncMutex::new(Some((db, profile.read_only))),
            last_used: Mutex::new(Instant::now()),
        };
        self.0.lock().unwrap().insert(id.clone(), Arc::new(tab));
        Ok(id)
    }
}
