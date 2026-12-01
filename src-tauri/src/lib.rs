mod bones;
mod cache;
mod scanner;
mod skeleton;
mod types;

use std::process::Command;
use tauri::Manager;
use types::{AnimationFileInfo, BoneMapping, SkeletonHierarchy};

#[tauri::command]
fn scan_animation_folder(path: String) -> Result<Vec<AnimationFileInfo>, String> {
    scanner::scan_folder(&path)
}

#[tauri::command]
fn suggest_bone_mapping(
    source_skeleton: SkeletonHierarchy,
    target_skeleton: SkeletonHierarchy,
) -> BoneMapping {
    bones::suggest_mapping(&source_skeleton, &target_skeleton)
}

#[tauri::command]
fn compute_rig_fingerprint(skeleton: SkeletonHierarchy) -> String {
    bones::rig_fingerprint(&skeleton)
}

#[tauri::command]
fn load_bone_mapping_cache(
    app_handle: tauri::AppHandle,
) -> Result<std::collections::HashMap<String, BoneMapping>, String> {
    cache::load_cache(&app_handle)
}

#[tauri::command]
fn save_bone_mapping_entry(
    app_handle: tauri::AppHandle,
    cache_key: String,
    mapping: BoneMapping,
) -> Result<(), String> {
    cache::save_to_cache(&app_handle, cache_key, mapping)
}

#[tauri::command]
fn extract_skeleton(path: String) -> Result<SkeletonHierarchy, String> {
    skeleton::extract_from_gltf(&path)
}

#[tauri::command]
fn load_session(app_handle: tauri::AppHandle) -> Result<cache::SessionState, String> {
    cache::load_session(&app_handle)
}

#[tauri::command]
fn save_session(
    app_handle: tauri::AppHandle,
    session: cache::SessionState,
) -> Result<(), String> {
    cache::save_session(&app_handle, &session)
}

/// Patch all materials in a GLB file to use alphaMode "OPAQUE".
/// FBX2glTF maps diffuse textures to both baseColor and alpha by default;
/// this strips the alpha interpretation so the texture only drives color.
fn fix_glb_alpha_mode(glb_path: &str) -> Result<(), String> {
    let data = std::fs::read(glb_path).map_err(|e| e.to_string())?;

    // GLB header: magic(4) + version(4) + length(4) = 12 bytes
    // Chunk: length(4) + type(4) + data(length)
    if data.len() < 20 {
        return Err("GLB too short".into());
    }

    let json_chunk_len = u32::from_le_bytes(data[12..16].try_into().unwrap()) as usize;
    let json_start = 20; // after header(12) + chunk header(8)
    let json_end = json_start + json_chunk_len;

    // Parse the JSON, stripping padding nulls
    let json_bytes = &data[json_start..json_end];
    let trimmed = json_bytes
        .iter()
        .rposition(|&b| b != 0x00 && b != 0x20)
        .map(|i| &json_bytes[..=i])
        .unwrap_or(json_bytes);
    let mut gltf: serde_json::Value =
        serde_json::from_slice(trimmed).map_err(|e| e.to_string())?;

    // Patch materials
    let mut changed = false;
    if let Some(materials) = gltf.get_mut("materials").and_then(|m| m.as_array_mut()) {
        for mat in materials.iter_mut() {
            let obj = mat.as_object_mut().ok_or("material is not an object")?;
            let current = obj.get("alphaMode").and_then(|v| v.as_str()).unwrap_or("");
            if current != "OPAQUE" {
                obj.insert(
                    "alphaMode".to_string(),
                    serde_json::Value::String("OPAQUE".to_string()),
                );
                changed = true;
            }
        }
    }

    if !changed {
        return Ok(());
    }

    // Rebuild GLB with patched JSON
    let new_json = serde_json::to_vec(&gltf).map_err(|e| e.to_string())?;
    // JSON chunk must be 4-byte aligned, padded with spaces (0x20)
    let padded_len = (new_json.len() + 3) & !3;
    let mut json_padded = new_json;
    json_padded.resize(padded_len, 0x20);

    let bin_offset = json_end;
    let bin_data = &data[bin_offset..];

    let total_len = 12 + 8 + padded_len + bin_data.len();
    let mut out = Vec::with_capacity(total_len);

    // Header
    out.extend_from_slice(&data[0..4]); // magic
    out.extend_from_slice(&data[4..8]); // version
    out.extend_from_slice(&(total_len as u32).to_le_bytes());

    // JSON chunk
    out.extend_from_slice(&(padded_len as u32).to_le_bytes());
    out.extend_from_slice(&0x4E4F534Au32.to_le_bytes()); // "JSON"
    out.extend_from_slice(&json_padded);

    // BIN chunk (unchanged)
    out.extend_from_slice(bin_data);

    std::fs::write(glb_path, &out).map_err(|e| e.to_string())?;
    Ok(())
}

/// Convert an FBX file to GLB using the bundled FBX2glTF sidecar binary.
/// Returns the path to the output GLB file.
#[tauri::command]
fn convert_fbx_to_glb(app_handle: tauri::AppHandle, fbx_path: String) -> Result<String, String> {
    let sidecar = app_handle
        .path()
        .resolve("binaries/FBX2glTF", tauri::path::BaseDirectory::Resource)
        .map_err(|e| format!("Failed to resolve FBX2glTF binary: {}", e))?;

    // If the resolved path doesn't exist, try the development path
    let binary_path = if sidecar.exists() {
        sidecar
    } else {
        // Development fallback: look in src-tauri/binaries/
        let dev_path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join("FBX2glTF-x86_64-unknown-linux-gnu");
        if dev_path.exists() {
            dev_path
        } else {
            return Err(format!("FBX2glTF binary not found at {:?} or {:?}", sidecar, dev_path));
        }
    };

    // Output to temp directory
    let temp_dir = std::env::temp_dir();
    let stem = std::path::Path::new(&fbx_path)
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy();
    let output_base = temp_dir.join(format!("fbx2gltf_{}", stem));
    let output_glb = format!("{}.glb", output_base.display());

    let result = Command::new(&binary_path)
        .arg("--binary")
        .arg("--input")
        .arg(&fbx_path)
        .arg("--output")
        .arg(output_base.to_string_lossy().as_ref())
        .output()
        .map_err(|e| format!("Failed to run FBX2glTF: {}", e))?;

    if !result.status.success() {
        let stderr = String::from_utf8_lossy(&result.stderr);
        return Err(format!("FBX2glTF failed: {}", stderr));
    }

    if !std::path::Path::new(&output_glb).exists() {
        return Err("FBX2glTF produced no output file".to_string());
    }

    // FBX2glTF maps diffuse textures to both baseColor AND alpha.
    // Patch materials to OPAQUE so the texture only drives color.
    fix_glb_alpha_mode(&output_glb)
        .map_err(|e| format!("Failed to fix GLB alpha mode: {}", e))?;

    Ok(output_glb)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            scan_animation_folder,
            suggest_bone_mapping,
            compute_rig_fingerprint,
            extract_skeleton,
            load_bone_mapping_cache,
            save_bone_mapping_entry,
            load_session,
            save_session,
            convert_fbx_to_glb,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
