use std::path::Path;
use walkdir::WalkDir;

use crate::types::{AnimationFileInfo, AnimationFormat};

fn detect_format(extension: &str) -> Option<AnimationFormat> {
    match extension.to_lowercase().as_str() {
        "fbx" => Some(AnimationFormat::Fbx),
        "gltf" => Some(AnimationFormat::Gltf),
        "glb" => Some(AnimationFormat::Glb),
        "bvh" => Some(AnimationFormat::Bvh),
        _ => None,
    }
}

pub fn scan_folder(root_path: &str) -> Result<Vec<AnimationFileInfo>, String> {
    let root = Path::new(root_path);
    if !root.exists() {
        return Err(format!("Path does not exist: {}", root_path));
    }
    if !root.is_dir() {
        return Err(format!("Path is not a directory: {}", root_path));
    }

    let mut files = Vec::new();

    for entry in WalkDir::new(root)
        .follow_links(true)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }

        let extension = match path.extension().and_then(|e| e.to_str()) {
            Some(ext) => ext,
            None => continue,
        };

        let format = match detect_format(extension) {
            Some(f) => f,
            None => continue,
        };

        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();

        let full_path = path.to_string_lossy().to_string();

        let relative_path = path
            .strip_prefix(root)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| full_path.clone());

        let subfolder = path
            .parent()
            .and_then(|p| p.strip_prefix(root).ok())
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        let file_size = entry.metadata().map(|m| m.len()).unwrap_or(0);

        files.push(AnimationFileInfo {
            name: file_name,
            path: full_path,
            relative_path,
            subfolder,
            format,
            file_size,
        });
    }

    files.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn test_scan_nonexistent_path() {
        let result = scan_folder("/nonexistent/path/12345");
        assert!(result.is_err());
    }

    #[test]
    fn test_scan_empty_dir() {
        let dir = std::env::temp_dir().join("anim_converter_test_empty");
        let _ = fs::create_dir_all(&dir);
        let result = scan_folder(dir.to_str().unwrap());
        assert!(result.is_ok());
        assert!(result.unwrap().is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_scan_with_animation_files() {
        let dir = std::env::temp_dir().join("anim_converter_test_scan");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // Create test files
        fs::write(dir.join("walk.glb"), b"fake glb").unwrap();
        fs::write(dir.join("run.fbx"), b"fake fbx").unwrap();
        fs::write(dir.join("readme.txt"), b"not an animation").unwrap();

        let sub = dir.join("combat");
        fs::create_dir_all(&sub).unwrap();
        fs::write(sub.join("slash.gltf"), b"fake gltf").unwrap();

        let result = scan_folder(dir.to_str().unwrap()).unwrap();
        assert_eq!(result.len(), 3);

        // Check formats detected correctly
        let glb = result.iter().find(|f| f.name == "walk.glb").unwrap();
        assert_eq!(glb.format, AnimationFormat::Glb);

        let fbx = result.iter().find(|f| f.name == "run.fbx").unwrap();
        assert_eq!(fbx.format, AnimationFormat::Fbx);

        let gltf = result.iter().find(|f| f.name == "slash.gltf").unwrap();
        assert_eq!(gltf.format, AnimationFormat::Gltf);
        assert_eq!(gltf.subfolder, "combat");

        let _ = fs::remove_dir_all(&dir);
    }
}
