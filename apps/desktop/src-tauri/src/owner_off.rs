//! The public build's stand-ins for the owner-only modules (archive.rs, phone.rs, practice.rs, replay.rs), so their code isn't in
//! the public app at all (cargo feature "owner" off; research/public-vs-owner-app-features-2026-11-29.md). Each does
//! nothing, and the replay window's commands answer as if there were no saved games.

pub mod archive {
    pub fn watch(_app: tauri::AppHandle) {}
    /// No backup in the public build, so never one being sent.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn busy() -> bool {
        false
    }
    #[tauri::command]
    pub fn my_champions(_app: tauri::AppHandle) -> serde_json::Value {
        serde_json::Value::Null
    }
}

pub mod phone {
    use serde_json::Value;
    use tauri::AppHandle;
    pub fn start(_app: &AppHandle) {}
    pub fn push(_script: &str) {}
    pub fn full(_script: &str) {}
    pub fn game_ended(_app: &AppHandle, _eog: &Value) {}
    pub fn game_started(_app: &AppHandle, _id: i64) {}
    pub fn file_last_game(_app: &AppHandle) {}
    #[tauri::command]
    pub fn companion_prefs(_prefs: Value) {}
}

pub mod practice {
    use serde_json::Value;
    use tauri::AppHandle;
    pub(crate) const PRACTICE_MODE: &str = "PRACTICETOOL";
    /// Nothing is read in the Practice Tool here: the watcher keeps its usual pace.
    pub(crate) const PRACTICE_EVERY: std::time::Duration = std::time::Duration::from_secs(5);
    pub fn tick(_app: &AppHandle, _agent: &ureq::Agent) {}
    #[tauri::command]
    pub fn practice_drills(_app: AppHandle) -> Value {
        Value::Null
    }
}

pub mod replay {
    use serde_json::Value;
    use tauri::AppHandle;
    pub fn open(_app: &AppHandle) {}
    #[tauri::command]
    pub fn replay_games(_app: AppHandle) -> Vec<Value> {
        Vec::new()
    }
    #[tauri::command]
    pub fn replay_game(_app: AppHandle, _id: String) -> Value {
        Value::Null
    }
    #[tauri::command]
    pub fn replay_png(_app: AppHandle, _id: String, _name: String) -> Option<String> {
        None
    }
    #[tauri::command]
    pub fn replay_history(_app: AppHandle) -> Option<String> {
        None
    }
    #[tauri::command]
    pub fn replay_history_part(_app: AppHandle, _name: String) -> Option<String> {
        None
    }
}
