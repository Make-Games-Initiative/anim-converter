use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::types::BoneMapping;

/// The on-disk cache structure: maps "sourceFingerprint::targetFingerprint" -> BoneMapping
type BoneMappingCache = HashMap<String, BoneMapping>;

/// A slot assignment for character mode
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotAssignment {
    pub slot: String,
    pub animation_path: Option<String>,
    pub animation_name: Option<String>,
}

/// Session state persisted between app restarts
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionState {
    /// Raw filesystem path to the last loaded model file
    pub model_path: Option<String>,
    /// Raw filesystem path to the last selected animation folder
    pub animation_folder: Option<String>,
    /// Current app mode ("standard" or "character")
    #[serde(default)]
    pub mode: Option<String>,
    /// Slot assignments for character mode
    #[serde(default)]
    pub slot_assignments: Option<Vec<SlotAssignment>>,
}

/// Get the cache file path in the app's data directory
fn cache_file_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    let data_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data directory: {}", e))?;

    // Ensure the directory exists
    fs::create_dir_all(&data_dir)
        .map_err(|e| format!("Failed to create data directory: {}", e))?;

    Ok(data_dir.join("bone_mapping_cache.json"))
}

/// Load the bone mapping cache from disk
pub fn load_cache(app_handle: &tauri::AppHandle) -> Result<BoneMappingCache, String> {
    let path = cache_file_path(app_handle)?;

    if !path.exists() {
        return Ok(HashMap::new());
    }

    let contents = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read cache file: {}", e))?;

    serde_json::from_str(&contents)
        .map_err(|e| format!("Failed to parse cache file: {}", e))
}

/// Save a single bone mapping entry to the disk cache
pub fn save_to_cache(
    app_handle: &tauri::AppHandle,
    cache_key: String,
    mapping: BoneMapping,
) -> Result<(), String> {
    let path = cache_file_path(app_handle)?;

    // Load existing cache (or start fresh)
    let mut cache = if path.exists() {
        let contents = fs::read_to_string(&path).unwrap_or_default();
        serde_json::from_str::<BoneMappingCache>(&contents).unwrap_or_default()
    } else {
        HashMap::new()
    };

    // Insert/update the entry
    cache.insert(cache_key, mapping);

    // Write back
    let json = serde_json::to_string_pretty(&cache)
        .map_err(|e| format!("Failed to serialize cache: {}", e))?;

    fs::write(&path, json)
        .map_err(|e| format!("Failed to write cache file: {}", e))?;

    Ok(())
}

/// Get the session file path
fn session_file_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    let data_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data directory: {}", e))?;

    fs::create_dir_all(&data_dir)
        .map_err(|e| format!("Failed to create data directory: {}", e))?;

    Ok(data_dir.join("session.json"))
}

/// Load session state from disk
pub fn load_session(app_handle: &tauri::AppHandle) -> Result<SessionState, String> {
    let path = session_file_path(app_handle)?;

    if !path.exists() {
        return Ok(SessionState::default());
    }

    let contents = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read session file: {}", e))?;

    serde_json::from_str(&contents)
        .map_err(|e| format!("Failed to parse session file: {}", e))
}

/// Save session state to disk
pub fn save_session(app_handle: &tauri::AppHandle, session: &SessionState) -> Result<(), String> {
    let path = session_file_path(app_handle)?;

    let json = serde_json::to_string_pretty(session)
        .map_err(|e| format!("Failed to serialize session: {}", e))?;

    fs::write(&path, json)
        .map_err(|e| format!("Failed to write session file: {}", e))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::BoneMappingEntry;

    #[test]
    fn test_cache_serialization_roundtrip() {
        let mapping = BoneMapping {
            source_scheme: "mixamo".to_string(),
            target_scheme: "custom".to_string(),
            entries: vec![BoneMappingEntry {
                source: "mixamorig:Hips".to_string(),
                target: "Hips".to_string(),
                confidence: 0.95,
                match_reasons: vec!["root_bone".to_string()],
            }],
            mappings: {
                let mut m = HashMap::new();
                m.insert("mixamorig:Hips".to_string(), "Hips".to_string());
                m
            },
        };

        let mut cache: BoneMappingCache = HashMap::new();
        cache.insert("abc123::def456".to_string(), mapping.clone());

        let json = serde_json::to_string_pretty(&cache).unwrap();
        let restored: BoneMappingCache = serde_json::from_str(&json).unwrap();

        assert_eq!(restored.len(), 1);
        let restored_mapping = restored.get("abc123::def456").unwrap();
        assert_eq!(restored_mapping.source_scheme, "mixamo");
        assert_eq!(restored_mapping.mappings.get("mixamorig:Hips"), Some(&"Hips".to_string()));
    }

    #[test]
    fn test_session_serialization_roundtrip() {
        let session = SessionState {
            model_path: Some("/home/user/models/character.fbx".to_string()),
            animation_folder: Some("/home/user/animations".to_string()),
            mode: None,
            slot_assignments: None,
        };

        let json = serde_json::to_string_pretty(&session).unwrap();
        let restored: SessionState = serde_json::from_str(&json).unwrap();

        assert_eq!(restored.model_path, Some("/home/user/models/character.fbx".to_string()));
        assert_eq!(restored.animation_folder, Some("/home/user/animations".to_string()));
    }

    #[test]
    fn test_session_default_is_empty() {
        let session = SessionState::default();
        assert!(session.model_path.is_none());
        assert!(session.animation_folder.is_none());

        let json = serde_json::to_string(&session).unwrap();
        let restored: SessionState = serde_json::from_str(&json).unwrap();
        assert!(restored.model_path.is_none());
    }
}
