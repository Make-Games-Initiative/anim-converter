use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::types::{BoneNode, SkeletonHierarchy};

/// FBX2glTF adds leaf terminator bones with `_end` suffix (e.g. "LeftHandThumb4_end").
/// These are non-deforming, carry no animation data, and clutter the bone mapping.
fn is_end_bone(name: &str, children: &[String]) -> bool {
    children.is_empty() && name.ends_with("_end")
}

/// Extract skeleton hierarchy from a glTF/glB file
pub fn extract_from_gltf(path: &str) -> Result<SkeletonHierarchy, String> {
    let file_path = Path::new(path);
    if !file_path.exists() {
        return Err(format!("File not found: {path}"));
    }

    let (document, _buffers, _images) = gltf::import(file_path)
        .map_err(|e| format!("Failed to parse glTF: {e}"))?;

    // Strategy 1: Extract from skins (preferred — gives us the actual joint list)
    if let Some(skeleton) = extract_from_skins(&document) {
        return Ok(skeleton);
    }

    // Strategy 2: Extract from animation track target nodes
    if let Some(skeleton) = extract_from_animations(&document) {
        return Ok(skeleton);
    }

    Err("No skeleton found in file (no skins or animation targets)".to_string())
}

/// Extract skeleton from skin joint definitions
fn extract_from_skins(document: &gltf::Document) -> Option<SkeletonHierarchy> {
    let skin = document.skins().next()?;

    // Collect joint node indices
    let joint_indices: HashSet<usize> = skin.joints().map(|j| j.index()).collect();
    if joint_indices.is_empty() {
        return None;
    }

    // Build node parent map from the scene graph
    let mut parent_map: HashMap<usize, usize> = HashMap::new();
    for node in document.nodes() {
        for child in node.children() {
            parent_map.insert(child.index(), node.index());
        }
    }

    // Build bones from joint nodes
    let mut bones: Vec<BoneNode> = Vec::new();
    let mut root_name: Option<String> = None;

    // Compute depths by walking up parent chains
    for joint in skin.joints() {
        let name = joint.name().unwrap_or(&format!("Joint_{}", joint.index())).to_string();

        // Find parent (must also be a joint)
        let parent_name = parent_map.get(&joint.index()).and_then(|&parent_idx| {
            if joint_indices.contains(&parent_idx) {
                let parent_node = document.nodes().nth(parent_idx)?;
                Some(
                    parent_node
                        .name()
                        .unwrap_or(&format!("Joint_{parent_idx}"))
                        .to_string(),
                )
            } else {
                None
            }
        });

        // Find children that are also joints
        let children: Vec<String> = joint
            .children()
            .filter(|c| joint_indices.contains(&c.index()))
            .map(|c| {
                c.name()
                    .unwrap_or(&format!("Joint_{}", c.index()))
                    .to_string()
            })
            .collect();

        // Compute depth by walking up the parent chain within joints
        let depth = compute_depth(joint.index(), &parent_map, &joint_indices);

        if is_end_bone(&name, &children) {
            continue;
        }

        if parent_name.is_none() {
            root_name = Some(name.clone());
        }

        bones.push(BoneNode {
            name,
            parent: parent_name,
            children,
            depth,
        });
    }

    // Remove references to filtered-out end bones from children lists
    let filtered_names: HashSet<String> = bones.iter().map(|b| b.name.clone()).collect();
    for bone in &mut bones {
        bone.children.retain(|c| filtered_names.contains(c));
    }

    let root = root_name?;
    Some(SkeletonHierarchy { bones, root })
}

/// Extract skeleton from animation channel targets
fn extract_from_animations(document: &gltf::Document) -> Option<SkeletonHierarchy> {
    // Collect all animated node indices
    let mut animated_indices: HashSet<usize> = HashSet::new();
    for animation in document.animations() {
        for channel in animation.channels() {
            animated_indices.insert(channel.target().node().index());
        }
    }

    if animated_indices.is_empty() {
        return None;
    }

    // Build node parent map
    let mut parent_map: HashMap<usize, usize> = HashMap::new();
    for node in document.nodes() {
        for child in node.children() {
            parent_map.insert(child.index(), node.index());
        }
    }

    // Also include ancestors up to root that connect animated nodes
    let mut all_relevant: HashSet<usize> = animated_indices.clone();
    for &idx in &animated_indices {
        let mut current = idx;
        while let Some(&parent_idx) = parent_map.get(&current) {
            all_relevant.insert(parent_idx);
            current = parent_idx;
        }
    }

    // Build bones
    let mut bones: Vec<BoneNode> = Vec::new();
    let mut root_name: Option<String> = None;

    for node in document.nodes() {
        if !all_relevant.contains(&node.index()) {
            continue;
        }

        let name = node
            .name()
            .unwrap_or(&format!("Node_{}", node.index()))
            .to_string();

        let parent_name = parent_map.get(&node.index()).and_then(|&parent_idx| {
            if all_relevant.contains(&parent_idx) {
                let parent_node = document.nodes().nth(parent_idx)?;
                Some(
                    parent_node
                        .name()
                        .unwrap_or(&format!("Node_{parent_idx}"))
                        .to_string(),
                )
            } else {
                None
            }
        });

        let children: Vec<String> = node
            .children()
            .filter(|c| all_relevant.contains(&c.index()))
            .map(|c| {
                c.name()
                    .unwrap_or(&format!("Node_{}", c.index()))
                    .to_string()
            })
            .collect();

        let depth = compute_depth(node.index(), &parent_map, &all_relevant);

        if is_end_bone(&name, &children) {
            continue;
        }

        if parent_name.is_none() {
            root_name = Some(name.clone());
        }

        bones.push(BoneNode {
            name,
            parent: parent_name,
            children,
            depth,
        });
    }

    // Remove references to filtered-out end bones from children lists
    let filtered_names: HashSet<String> = bones.iter().map(|b| b.name.clone()).collect();
    for bone in &mut bones {
        bone.children.retain(|c| filtered_names.contains(c));
    }

    let root = root_name?;
    Some(SkeletonHierarchy { bones, root })
}

/// Compute depth of a node within the relevant set by walking up parent chain
fn compute_depth(
    node_idx: usize,
    parent_map: &HashMap<usize, usize>,
    relevant_set: &HashSet<usize>,
) -> u32 {
    let mut depth = 0;
    let mut current = node_idx;
    while let Some(&parent_idx) = parent_map.get(&current) {
        if relevant_set.contains(&parent_idx) {
            depth += 1;
        }
        current = parent_idx;
    }
    depth
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_nonexistent_file() {
        let result = extract_from_gltf("/nonexistent/file.glb");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("File not found"));
    }

    #[test]
    fn test_extract_from_real_glb() {
        // Test with an actual animation file if one is supplied via
        // ANIMATION_CONVERTER_TEST_GLB; skipped otherwise.
        let test_path_owned = match std::env::var("ANIMATION_CONVERTER_TEST_GLB") {
            Ok(p) => p,
            Err(_) => return,
        };
        let test_path = test_path_owned.as_str();
        let path = Path::new(test_path);
        if !path.exists() {
            // Skip test if file not available
            return;
        }

        let result = extract_from_gltf(test_path);
        assert!(result.is_ok(), "Failed to extract skeleton: {:?}", result.err());

        let skeleton = result.unwrap();
        assert!(!skeleton.bones.is_empty(), "Skeleton should have bones");
        assert!(!skeleton.root.is_empty(), "Root bone name should not be empty");

        // Verify hierarchy integrity
        let bone_names: HashSet<&str> = skeleton.bones.iter().map(|b| b.name.as_str()).collect();
        assert!(bone_names.contains(skeleton.root.as_str()), "Root must be in bone list");

        // Root bone should have no parent
        let root_bone = skeleton.bones.iter().find(|b| b.name == skeleton.root).unwrap();
        assert!(root_bone.parent.is_none(), "Root should have no parent");
        assert_eq!(root_bone.depth, 0, "Root should be at depth 0");

        // All parents should reference existing bones
        for bone in &skeleton.bones {
            if let Some(ref parent) = bone.parent {
                assert!(bone_names.contains(parent.as_str()),
                    "Parent '{}' of bone '{}' not found in bone list", parent, bone.name);
            }
            for child in &bone.children {
                assert!(bone_names.contains(child.as_str()),
                    "Child '{}' of bone '{}' not found in bone list", child, bone.name);
            }
        }

        // Non-root bones should have depth > 0
        for bone in &skeleton.bones {
            if bone.name != skeleton.root {
                assert!(bone.depth > 0 || bone.parent.is_none(),
                    "Non-root bone '{}' should have depth > 0", bone.name);
            }
        }
    }
}
