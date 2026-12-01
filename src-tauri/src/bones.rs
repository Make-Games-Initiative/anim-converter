use std::collections::HashMap;

use crate::types::{BoneMapping, BoneMappingEntry, BoneNode, SkeletonHierarchy};

/// Common prefixes to strip during bone name normalization
const STRIP_PREFIXES: &[&str] = &[
    "mixamorig:",
    "mixamorig_",
    "Bip001_",
    "Bip01_",
    "Bip001 ",
    "Bip01 ",
    "Armature|",
    "metarig_",
];

/// Normalize a bone name for comparison: strip known prefixes, lowercase, remove separators
pub fn normalize_bone_name(name: &str) -> String {
    let mut cleaned = name.to_string();

    // Strip known prefixes
    for prefix in STRIP_PREFIXES {
        if let Some(stripped) = cleaned.strip_prefix(prefix) {
            cleaned = stripped.to_string();
            break;
        }
    }

    // Lowercase, remove common separators
    cleaned
        .to_lowercase()
        .replace(['_', '-', ' ', '.', ':'], "")
}

// ---------------------------------------------------------------------------
// Semantic bone name analysis
// ---------------------------------------------------------------------------

/// Which side of the body a bone belongs to
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Side {
    Left,
    Right,
    Center,
}

/// Canonical body region
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum BodyRegion {
    Hips,
    Spine,
    SpineUpper,  // chest / spine1 / spine2
    Neck,
    Head,
    HeadTop,
    Eye,
    Jaw,
    Shoulder,    // clavicle / collar
    UpperArm,
    ForeArm,
    Hand,
    Thumb,
    IndexFinger,
    MiddleFinger,
    RingFinger,
    PinkyFinger,
    UpperLeg,    // thigh / buttock / upleg
    LowerLeg,    // shin / calf / leg (below knee)
    Foot,
    Toe,
    Unknown,
}

/// Extract laterality (left/right/center) from a normalized bone name
fn detect_side(norm: &str) -> Side {
    // Check for explicit left/right keywords first (longer matches before shorter)
    if norm.starts_with("left") || norm.starts_with("l_")
        || norm.ends_with("left") || norm.ends_with("_l")
        || norm.contains("left")
    {
        return Side::Left;
    }
    if norm.starts_with("right") || norm.starts_with("r_")
        || norm.ends_with("right") || norm.ends_with("_r")
        || norm.contains("right")
    {
        return Side::Right;
    }

    // Single-char prefix convention: lSomething / rSomething
    // Must be followed by an uppercase-derived token (after normalization everything
    // is lowercase, so we check the *original* convention via the normalized form).
    // Common patterns: "lthigh", "rthigh", "lshldr", "rshldr", "lhand", "rhand"
    if norm.len() > 1 {
        let second = norm.as_bytes()[1];
        // After normalization separators are removed so "l" prefix directly abuts the body part
        if norm.starts_with('l') && second != b'o' && second != b'e' && second != b'i' && second != b'u' && second != b'a' {
            // Avoid false positives: "left" already handled, skip "lo...", "le...", "li...", "lu...", "la..."
            // which are common word starts (like "lower", "leg")
            return Side::Left;
        }
        if norm.starts_with('r') && second != b'o' && second != b'e' && second != b'i' && second != b'u' && second != b'a' {
            return Side::Right;
        }
    }

    Side::Center
}

/// Map a normalized bone name to a canonical body region
fn detect_region(norm: &str) -> BodyRegion {
    // Order matters — check more specific patterns first

    // Fingers (must come before "hand" checks since names contain "hand")
    if norm.contains("thumb") { return BodyRegion::Thumb; }
    if norm.contains("index") { return BodyRegion::IndexFinger; }
    if norm.contains("mid") && (norm.contains("finger") || norm.contains("hand") || norm.ends_with("mid1") || norm.ends_with("mid2") || norm.ends_with("mid3")) {
        return BodyRegion::MiddleFinger;
    }
    if norm.contains("middle") { return BodyRegion::MiddleFinger; }
    if norm.contains("ring") { return BodyRegion::RingFinger; }
    if norm.contains("pinky") || norm.contains("little") { return BodyRegion::PinkyFinger; }

    // Hand (after fingers)
    if norm.contains("hand") || norm.contains("wrist") { return BodyRegion::Hand; }

    // Arms — check shoulder/collar/clavicle first (before generic "arm" matches)
    if norm.contains("shoulder") || norm.contains("shldr") || norm.contains("collar") || norm.contains("clavicle") {
        return BodyRegion::Shoulder;
    }
    if norm.contains("forearm") || norm.contains("lowerarm") || norm.contains("elbow") {
        return BodyRegion::ForeArm;
    }
    if norm.contains("upperarm") || norm.contains("uparm") {
        return BodyRegion::UpperArm;
    }
    // "arm" alone (not forearm/upperarm) — likely upper arm
    if norm.contains("arm") && !norm.contains("fore") && !norm.contains("lower") {
        return BodyRegion::UpperArm;
    }

    // Toes (before foot)
    if norm.contains("toe") { return BodyRegion::Toe; }

    // Foot
    if norm.contains("foot") || norm.contains("ankle") { return BodyRegion::Foot; }

    // Lower leg
    if norm.contains("shin") || norm.contains("calf") || norm.contains("lowerleg") {
        return BodyRegion::LowerLeg;
    }
    // "leg" alone in mixamo means lower leg (below knee): "LeftLeg" = left lower leg
    if norm.contains("leg") && !norm.contains("upleg") && !norm.contains("upperleg") {
        return BodyRegion::LowerLeg;
    }

    // Upper leg
    if norm.contains("thigh") || norm.contains("upleg") || norm.contains("upperleg") || norm.contains("buttock") {
        return BodyRegion::UpperLeg;
    }

    // Head / neck / eye / jaw
    if norm.contains("headtop") { return BodyRegion::HeadTop; }
    if norm.contains("head") { return BodyRegion::Head; }
    if norm.contains("neck") { return BodyRegion::Neck; }
    if norm.contains("eye") { return BodyRegion::Eye; }
    if norm.contains("jaw") { return BodyRegion::Jaw; }

    // Spine / chest
    if norm.contains("chest") { return BodyRegion::SpineUpper; }
    if norm.contains("spine2") || norm.contains("spine3") { return BodyRegion::SpineUpper; }
    if norm.contains("spine1") { return BodyRegion::SpineUpper; }
    if norm.contains("spine") || norm.contains("abdomen") || norm.contains("torso") {
        return BodyRegion::Spine;
    }

    // Hips / pelvis
    if norm.contains("hip") || norm.contains("pelvis") || norm.contains("root") {
        return BodyRegion::Hips;
    }

    BodyRegion::Unknown
}

/// Check if two body regions are compatible (same or closely related)
fn region_compatibility(a: BodyRegion, b: BodyRegion) -> f64 {
    if a == b {
        return 1.0;
    }

    // Close relatives get partial credit
    match (a, b) {
        // Spine variants
        (BodyRegion::Spine, BodyRegion::SpineUpper) | (BodyRegion::SpineUpper, BodyRegion::Spine) => 0.5,
        // Shoulder ↔ UpperArm (collar can match shoulder bone)
        (BodyRegion::Shoulder, BodyRegion::UpperArm) | (BodyRegion::UpperArm, BodyRegion::Shoulder) => 0.4,
        // Head ↔ HeadTop
        (BodyRegion::Head, BodyRegion::HeadTop) | (BodyRegion::HeadTop, BodyRegion::Head) => 0.3,
        // Hips ↔ Spine (sometimes abdomen is mapped to hips area)
        (BodyRegion::Hips, BodyRegion::Spine) | (BodyRegion::Spine, BodyRegion::Hips) => 0.3,
        // Finger types — some partial credit between different fingers
        (BodyRegion::Thumb, BodyRegion::IndexFinger)
        | (BodyRegion::IndexFinger, BodyRegion::Thumb)
        | (BodyRegion::IndexFinger, BodyRegion::MiddleFinger)
        | (BodyRegion::MiddleFinger, BodyRegion::IndexFinger)
        | (BodyRegion::MiddleFinger, BodyRegion::RingFinger)
        | (BodyRegion::RingFinger, BodyRegion::MiddleFinger)
        | (BodyRegion::RingFinger, BodyRegion::PinkyFinger)
        | (BodyRegion::PinkyFinger, BodyRegion::RingFinger) => 0.2,
        // Toe ↔ Foot
        (BodyRegion::Toe, BodyRegion::Foot) | (BodyRegion::Foot, BodyRegion::Toe) => 0.3,
        _ => 0.0,
    }
}

/// Compute semantic name score (0.0 - 1.0) based on body region + laterality
fn semantic_name_score(source: &str, target: &str) -> f64 {
    let s_norm = normalize_bone_name(source);
    let t_norm = normalize_bone_name(target);

    // Exact match after normalization
    if s_norm == t_norm {
        return 1.0;
    }

    let s_side = detect_side(&s_norm);
    let t_side = detect_side(&t_norm);
    let s_region = detect_region(&s_norm);
    let t_region = detect_region(&t_norm);

    // Hard constraint: left/right must match (center is flexible)
    if s_side != Side::Center && t_side != Side::Center && s_side != t_side {
        return 0.0; // Never match left to right
    }

    // Side bonus when both explicitly match
    let side_bonus = if s_side != Side::Center && s_side == t_side {
        0.15
    } else {
        0.0
    };

    // Region compatibility
    let region_score = if s_region == BodyRegion::Unknown || t_region == BodyRegion::Unknown {
        // Fall back to Jaro-Winkler when we can't identify the region
        let jw = strsim::jaro_winkler(&s_norm, &t_norm);
        let containment = if s_norm.contains(&t_norm) || t_norm.contains(&s_norm) { 0.1 } else { 0.0 };
        (jw + containment).min(1.0)
    } else {
        region_compatibility(s_region, t_region)
    };

    (region_score + side_bonus).min(1.0)
}

/// Compute name similarity score between two bone names (0.0 - 1.0)
/// Uses semantic matching (body region + laterality) with Jaro-Winkler fallback
pub fn name_similarity(source: &str, target: &str) -> f64 {
    let semantic = semantic_name_score(source, target);
    let s_norm = normalize_bone_name(source);
    let t_norm = normalize_bone_name(target);
    let jw = strsim::jaro_winkler(&s_norm, &t_norm);

    // Use the better of semantic and fuzzy, but strongly prefer semantic when available
    if semantic > 0.0 {
        semantic.max(jw)
    } else {
        // Semantic returned 0 (side conflict) — heavily penalize
        jw * 0.1
    }
}

/// Build lookup maps from a SkeletonHierarchy for fast access
fn build_bone_map(skeleton: &SkeletonHierarchy) -> HashMap<String, &BoneNode> {
    skeleton.bones.iter().map(|b| (b.name.clone(), b)).collect()
}

/// Count total descendants of a bone
fn count_descendants(bone_name: &str, bone_map: &HashMap<String, &BoneNode>) -> usize {
    let bone = match bone_map.get(bone_name) {
        Some(b) => b,
        None => return 0,
    };
    let mut count = 0;
    for child in &bone.children {
        count += 1 + count_descendants(child, bone_map);
    }
    count
}

/// Compute topology score between a source bone and a candidate target bone
fn topology_score(
    source: &BoneNode,
    target: &BoneNode,
    source_map: &HashMap<String, &BoneNode>,
    target_map: &HashMap<String, &BoneNode>,
    current_mapping: &HashMap<String, String>,
    source_max_depth: u32,
    target_max_depth: u32,
) -> f64 {
    let max_depth = source_max_depth.max(target_max_depth).max(1) as f64;

    // 1. Depth match (0.25 weight)
    let depth_diff = (source.depth as f64 - target.depth as f64).abs();
    let depth_score = 1.0 - (depth_diff / max_depth).min(1.0);

    // 2. Parent match (0.30 weight) - strongest signal
    let parent_score = match (&source.parent, &target.parent) {
        (None, None) => 1.0, // Both are roots
        (Some(sp), Some(tp)) => {
            if current_mapping.get(sp.as_str()) == Some(tp) {
                1.0 // Parents are mapped to each other
            } else {
                0.0
            }
        }
        _ => 0.0, // One is root, other isn't
    };

    // 3. Child count similarity (0.20 weight)
    let sc = source.children.len() as f64;
    let tc = target.children.len() as f64;
    let max_children = sc.max(tc);
    let child_count_score = if max_children == 0.0 {
        1.0 // Both are leaves
    } else {
        1.0 - ((sc - tc).abs() / max_children).min(1.0)
    };

    // 4. Subtree shape similarity (0.25 weight)
    let source_desc = count_descendants(&source.name, source_map) as f64;
    let target_desc = count_descendants(&target.name, target_map) as f64;
    let max_desc = source_desc.max(target_desc);
    let subtree_score = if max_desc == 0.0 {
        1.0
    } else {
        1.0 - ((source_desc - target_desc).abs() / max_desc).min(1.0)
    };

    0.25 * depth_score + 0.30 * parent_score + 0.20 * child_count_score + 0.25 * subtree_score
}

/// Check if a source bone's subtree has no viable target matches
/// (target bone is a leaf but source bone has many descendants)
fn is_unmappable_subtree(
    source: &BoneNode,
    target: &BoneNode,
    source_map: &HashMap<String, &BoneNode>,
    target_map: &HashMap<String, &BoneNode>,
) -> bool {
    let source_desc = count_descendants(&source.name, source_map);
    let target_desc = count_descendants(&target.name, target_map);

    // Source has descendants but target is a leaf or has much fewer
    source_desc > 2 && target_desc == 0
}

/// Suggest bone mapping between two skeleton hierarchies using semantic + topology matching
pub fn suggest_mapping(
    source: &SkeletonHierarchy,
    target: &SkeletonHierarchy,
) -> BoneMapping {
    let source_map = build_bone_map(source);
    let target_map = build_bone_map(target);

    let source_max_depth = source.bones.iter().map(|b| b.depth).max().unwrap_or(0);
    let target_max_depth = target.bones.iter().map(|b| b.depth).max().unwrap_or(0);

    let mut mapping: HashMap<String, String> = HashMap::new();
    let mut entries: Vec<BoneMappingEntry> = Vec::new();
    let mut mapped_targets: std::collections::HashSet<String> = std::collections::HashSet::new();

    // BFS from root outward for constraint propagation
    let mut queue = std::collections::VecDeque::new();
    queue.push_back(source.root.clone());

    while let Some(source_bone_name) = queue.pop_front() {
        let source_bone = match source_map.get(&source_bone_name) {
            Some(b) => b,
            None => continue,
        };

        // Add children to queue
        for child in &source_bone.children {
            queue.push_back(child.clone());
        }

        // Skip if already mapped
        if mapping.contains_key(&source_bone_name) {
            continue;
        }

        // Score all unmapped target bones
        let mut best_score = 0.0_f64;
        let mut best_target: Option<String> = None;
        let mut best_reasons: Vec<String> = Vec::new();

        for target_bone in &target.bones {
            if mapped_targets.contains(&target_bone.name) {
                continue;
            }

            let name_score = name_similarity(&source_bone.name, &target_bone.name);
            let topo_score = topology_score(
                source_bone,
                target_bone,
                &source_map,
                &target_map,
                &mapping,
                source_max_depth,
                target_max_depth,
            );

            // Name-dominant scoring: 65% name (semantic), 35% topology
            let total = 0.65 * name_score + 0.35 * topo_score;

            if total > best_score {
                best_score = total;
                best_target = Some(target_bone.name.clone());
                best_reasons = Vec::new();
                if name_score > 0.7 {
                    best_reasons.push("name_similar".to_string());
                }
                if source_bone.parent.is_none() && target_bone.parent.is_none() {
                    best_reasons.push("root_bone".to_string());
                }
                if let (Some(sp), Some(tp)) = (&source_bone.parent, &target_bone.parent) {
                    if mapping.get(sp.as_str()) == Some(tp) {
                        best_reasons.push("parent_matched".to_string());
                    }
                }
                if source_bone.depth == target_bone.depth {
                    best_reasons.push("depth_match".to_string());
                }
                if source_bone.children.len() == target_bone.children.len() {
                    best_reasons.push("child_count_match".to_string());
                }
            }
        }

        // Apply minimum threshold
        if best_score < 0.3 || best_target.is_none() {
            entries.push(BoneMappingEntry {
                source: source_bone_name.clone(),
                target: String::new(),
                confidence: 0.0,
                match_reasons: vec!["no_match_found".to_string()],
            });
            continue;
        }

        let target_name = best_target.unwrap();

        // Check for unmappable subtree (detail mismatch)
        if let Some(tb) = target_map.get(&target_name) {
            if is_unmappable_subtree(source_bone, tb, &source_map, &target_map) {
                // Map this bone but mark children as unmappable
                mapping.insert(source_bone_name.clone(), target_name.clone());
                mapped_targets.insert(target_name.clone());
                entries.push(BoneMappingEntry {
                    source: source_bone_name.clone(),
                    target: target_name.clone(),
                    confidence: best_score,
                    match_reasons: best_reasons,
                });

                // Mark all descendants as unmappable
                let mut desc_queue = std::collections::VecDeque::new();
                for child in &source_bone.children {
                    desc_queue.push_back(child.clone());
                }
                while let Some(desc_name) = desc_queue.pop_front() {
                    if let Some(desc_bone) = source_map.get(&desc_name) {
                        entries.push(BoneMappingEntry {
                            source: desc_name.clone(),
                            target: String::new(),
                            confidence: 0.0,
                            match_reasons: vec!["no_target_equivalent".to_string()],
                        });
                        mapping.insert(desc_name.clone(), String::new());
                        for child in &desc_bone.children {
                            desc_queue.push_back(child.clone());
                        }
                    }
                }
                continue;
            }
        }

        mapping.insert(source_bone_name.clone(), target_name.clone());
        mapped_targets.insert(target_name.clone());
        entries.push(BoneMappingEntry {
            source: source_bone_name.clone(),
            target: target_name,
            confidence: best_score,
            match_reasons: best_reasons,
        });
    }

    // Build flat mappings (exclude empty targets)
    let flat_mappings: HashMap<String, String> = mapping
        .into_iter()
        .filter(|(_, v)| !v.is_empty())
        .collect();

    BoneMapping {
        source_scheme: String::new(),
        target_scheme: String::new(),
        entries,
        mappings: flat_mappings,
    }
}

/// Compute a fingerprint for a skeleton by hashing sorted bone names
pub fn rig_fingerprint(skeleton: &SkeletonHierarchy) -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let mut names: Vec<&str> = skeleton.bones.iter().map(|b| b.name.as_str()).collect();
    names.sort();

    let mut hasher = DefaultHasher::new();
    for name in &names {
        name.hash(&mut hasher);
    }
    format!("{:016x}", hasher.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_bone_name() {
        assert_eq!(normalize_bone_name("mixamorig:Hips"), "hips");
        assert_eq!(normalize_bone_name("Bip001_Spine"), "spine");
        assert_eq!(normalize_bone_name("Armature|LeftArm"), "leftarm");
        assert_eq!(normalize_bone_name("Left_Arm"), "leftarm");
        assert_eq!(normalize_bone_name("Hips"), "hips");
    }

    #[test]
    fn test_detect_side() {
        assert_eq!(detect_side("leftshoulder"), Side::Left);
        assert_eq!(detect_side("rightshoulder"), Side::Right);
        assert_eq!(detect_side("lshldr"), Side::Left);
        assert_eq!(detect_side("rshldr"), Side::Right);
        assert_eq!(detect_side("lthigh"), Side::Left);
        assert_eq!(detect_side("rthigh"), Side::Right);
        assert_eq!(detect_side("hips"), Side::Center);
        assert_eq!(detect_side("spine"), Side::Center);
        assert_eq!(detect_side("neck"), Side::Center);
        assert_eq!(detect_side("head"), Side::Center);
        assert_eq!(detect_side("lefthandindex1"), Side::Left);
        assert_eq!(detect_side("rightfoot"), Side::Right);
        assert_eq!(detect_side("lfoot"), Side::Left);
        assert_eq!(detect_side("rfoot"), Side::Right);
    }

    #[test]
    fn test_detect_region() {
        assert_eq!(detect_region("hips"), BodyRegion::Hips);
        assert_eq!(detect_region("spine"), BodyRegion::Spine);
        assert_eq!(detect_region("abdomen"), BodyRegion::Spine);
        assert_eq!(detect_region("chest"), BodyRegion::SpineUpper);
        assert_eq!(detect_region("spine1"), BodyRegion::SpineUpper);
        assert_eq!(detect_region("spine2"), BodyRegion::SpineUpper);
        assert_eq!(detect_region("neck"), BodyRegion::Neck);
        assert_eq!(detect_region("head"), BodyRegion::Head);
        assert_eq!(detect_region("leftshoulder"), BodyRegion::Shoulder);
        assert_eq!(detect_region("lcollar"), BodyRegion::Shoulder);
        assert_eq!(detect_region("leftarm"), BodyRegion::UpperArm);
        assert_eq!(detect_region("rshldr"), BodyRegion::Shoulder);
        assert_eq!(detect_region("leftforearm"), BodyRegion::ForeArm);
        assert_eq!(detect_region("lefthand"), BodyRegion::Hand);
        assert_eq!(detect_region("leftupleg"), BodyRegion::UpperLeg);
        assert_eq!(detect_region("rbuttock"), BodyRegion::UpperLeg);
        assert_eq!(detect_region("rthigh"), BodyRegion::UpperLeg);
        assert_eq!(detect_region("leftleg"), BodyRegion::LowerLeg);
        assert_eq!(detect_region("rshin"), BodyRegion::LowerLeg);
        assert_eq!(detect_region("leftfoot"), BodyRegion::Foot);
        assert_eq!(detect_region("lefttoebase"), BodyRegion::Toe);
        assert_eq!(detect_region("lefthandindex1"), BodyRegion::IndexFinger);
        assert_eq!(detect_region("rthumb1"), BodyRegion::Thumb);
        assert_eq!(detect_region("lmid1"), BodyRegion::MiddleFinger);
        assert_eq!(detect_region("rring1"), BodyRegion::RingFinger);
        assert_eq!(detect_region("lpinky1"), BodyRegion::PinkyFinger);
    }

    #[test]
    fn test_side_conflict_blocks_match() {
        // Left source should never match right target
        let score = semantic_name_score("lThigh", "mixamorig:RightUpLeg");
        assert!(score == 0.0, "Left-right conflict should score 0, got {score}");

        // Same side should match well
        let score_same = semantic_name_score("lThigh", "mixamorig:LeftUpLeg");
        assert!(score_same > 0.5, "Same-side same-region should score high, got {score_same}");
    }

    #[test]
    fn test_semantic_mapping_cases() {
        // The exact failing cases from the user's report
        assert!(name_similarity("rButtock", "mixamorig:RightUpLeg") > name_similarity("rButtock", "mixamorig:LeftUpLeg"),
            "rButtock should prefer RightUpLeg over LeftUpLeg");
        assert!(name_similarity("neck", "mixamorig:Neck") > name_similarity("neck", "mixamorig:LeftHandIndex1"),
            "neck should prefer Neck over LeftHandIndex1");
        assert!(name_similarity("head", "mixamorig:Head") > name_similarity("head", "mixamorig:LeftHandIndex2"),
            "head should prefer Head over LeftHandIndex2");
        assert!(name_similarity("rCollar", "mixamorig:RightShoulder") > name_similarity("rCollar", "mixamorig:Spine2"),
            "rCollar should prefer RightShoulder over Spine2");
        assert!(name_similarity("lShldr", "mixamorig:LeftShoulder") > name_similarity("lShldr", "mixamorig:RightShoulder"),
            "lShldr should prefer LeftShoulder over RightShoulder");
        assert!(name_similarity("rShin", "mixamorig:RightLeg") > name_similarity("rShin", "mixamorig:LeftFoot"),
            "rShin should prefer RightLeg over LeftFoot");
    }

    #[test]
    fn test_name_similarity() {
        // Exact after normalization
        assert!((name_similarity("mixamorig:Hips", "Hips") - 1.0).abs() < 0.001);
        // Similar names
        assert!(name_similarity("LeftArm", "L_Arm") > 0.4);
        // Very different
        assert!(name_similarity("Hips", "LeftFoot") < 0.6);
    }

    #[test]
    fn test_rig_fingerprint() {
        let skel1 = SkeletonHierarchy {
            root: "Hips".to_string(),
            bones: vec![
                BoneNode { name: "Hips".to_string(), parent: None, children: vec!["Spine".to_string()], depth: 0 },
                BoneNode { name: "Spine".to_string(), parent: Some("Hips".to_string()), children: vec![], depth: 1 },
            ],
        };
        let skel2 = SkeletonHierarchy {
            root: "Hips".to_string(),
            bones: vec![
                BoneNode { name: "Spine".to_string(), parent: Some("Hips".to_string()), children: vec![], depth: 1 },
                BoneNode { name: "Hips".to_string(), parent: None, children: vec!["Spine".to_string()], depth: 0 },
            ],
        };
        // Same bones in different order should produce the same fingerprint
        assert_eq!(rig_fingerprint(&skel1), rig_fingerprint(&skel2));
    }

    // Helper to build a bone node quickly
    fn bone(name: &str, parent: Option<&str>, children: Vec<&str>, depth: u32) -> BoneNode {
        BoneNode {
            name: name.to_string(),
            parent: parent.map(|s| s.to_string()),
            children: children.into_iter().map(|s| s.to_string()).collect(),
            depth,
        }
    }

    #[test]
    fn test_topology_depth_match() {
        let source_bones = vec![
            bone("Root", None, vec!["A"], 0),
            bone("A", Some("Root"), vec![], 1),
        ];
        let target_bones = vec![
            bone("Root", None, vec!["X", "Y"], 0),
            bone("X", Some("Root"), vec![], 1),
            bone("Y", Some("Root"), vec!["Z"], 1),
            bone("Z", Some("Y"), vec![], 2),
        ];

        let source_skel = SkeletonHierarchy { root: "Root".to_string(), bones: source_bones };
        let target_skel = SkeletonHierarchy { root: "Root".to_string(), bones: target_bones };
        let source_map = build_bone_map(&source_skel);
        let target_map = build_bone_map(&target_skel);

        let mapping = HashMap::new();

        let score_same = topology_score(
            source_map["A"], target_map["X"],
            &source_map, &target_map, &mapping, 1, 2,
        );

        let score_diff = topology_score(
            source_map["A"], target_map["Z"],
            &source_map, &target_map, &mapping, 1, 2,
        );

        assert!(score_same > score_diff,
            "Same-depth score ({score_same}) should be higher than different-depth score ({score_diff})");
    }

    #[test]
    fn test_topology_parent_match() {
        let source_bones = vec![
            bone("Root", None, vec!["A"], 0),
            bone("A", Some("Root"), vec![], 1),
        ];
        let target_bones = vec![
            bone("TRoot", None, vec!["B"], 0),
            bone("B", Some("TRoot"), vec![], 1),
        ];

        let source_skel = SkeletonHierarchy { root: "Root".to_string(), bones: source_bones };
        let target_skel = SkeletonHierarchy { root: "TRoot".to_string(), bones: target_bones };
        let source_map = build_bone_map(&source_skel);
        let target_map = build_bone_map(&target_skel);

        let mut with_parent = HashMap::new();
        with_parent.insert("Root".to_string(), "TRoot".to_string());

        let score_with = topology_score(
            source_map["A"], target_map["B"],
            &source_map, &target_map, &with_parent, 1, 1,
        );

        let without_parent = HashMap::new();
        let score_without = topology_score(
            source_map["A"], target_map["B"],
            &source_map, &target_map, &without_parent, 1, 1,
        );

        let diff = score_with - score_without;
        assert!((diff - 0.30).abs() < 0.001,
            "Parent match should contribute 0.30 to score, got diff={diff}");
    }

    #[test]
    fn test_topology_parent_both_roots() {
        let source_bones = vec![bone("Root", None, vec![], 0)];
        let target_bones = vec![bone("TRoot", None, vec![], 0)];

        let source_skel = SkeletonHierarchy { root: "Root".to_string(), bones: source_bones };
        let target_skel = SkeletonHierarchy { root: "TRoot".to_string(), bones: target_bones };
        let source_map = build_bone_map(&source_skel);
        let target_map = build_bone_map(&target_skel);
        let mapping = HashMap::new();

        let score = topology_score(
            source_map["Root"], target_map["TRoot"],
            &source_map, &target_map, &mapping, 0, 0,
        );

        assert!((score - 1.0).abs() < 0.001,
            "Two identical root leaves should score 1.0, got {score}");
    }

    #[test]
    fn test_topology_child_count_similarity() {
        let source_bones = vec![
            bone("Root", None, vec!["A", "B", "C"], 0),
            bone("A", Some("Root"), vec![], 1),
            bone("B", Some("Root"), vec![], 1),
            bone("C", Some("Root"), vec![], 1),
        ];
        let target_bones = vec![
            bone("T3", None, vec!["X", "Y", "Z"], 0),
            bone("X", Some("T3"), vec![], 1),
            bone("Y", Some("T3"), vec![], 1),
            bone("Z", Some("T3"), vec![], 1),
            bone("T1", None, vec!["W"], 0),
            bone("W", Some("T1"), vec![], 1),
        ];

        let source_skel = SkeletonHierarchy {
            root: "Root".to_string(),
            bones: source_bones,
        };
        let target_skel = SkeletonHierarchy {
            root: "T3".to_string(),
            bones: target_bones,
        };
        let source_map = build_bone_map(&source_skel);
        let target_map = build_bone_map(&target_skel);
        let mapping = HashMap::new();

        let score_match = topology_score(
            source_map["Root"], target_map["T3"],
            &source_map, &target_map, &mapping, 1, 1,
        );

        let score_mismatch = topology_score(
            source_map["Root"], target_map["T1"],
            &source_map, &target_map, &mapping, 1, 1,
        );

        assert!(score_match > score_mismatch,
            "Same child count score ({score_match}) should be higher than different ({score_mismatch})");
    }

    #[test]
    fn test_topology_subtree_shape() {
        let source_bones = vec![
            bone("Root", None, vec!["Spine"], 0),
            bone("Spine", Some("Root"), vec!["Chest"], 1),
            bone("Chest", Some("Spine"), vec!["Head"], 2),
            bone("Head", Some("Chest"), vec![], 3),
        ];
        let target_bones_deep = vec![
            bone("Root", None, vec!["Spine"], 0),
            bone("Spine", Some("Root"), vec!["Chest"], 1),
            bone("Chest", Some("Spine"), vec!["Neck"], 2),
            bone("Neck", Some("Chest"), vec![], 3),
        ];
        let target_bones_shallow = vec![
            bone("Root", None, vec!["Leaf"], 0),
            bone("Leaf", Some("Root"), vec![], 1),
        ];

        let source_skel = SkeletonHierarchy { root: "Root".to_string(), bones: source_bones };
        let deep_skel = SkeletonHierarchy { root: "Root".to_string(), bones: target_bones_deep };
        let shallow_skel = SkeletonHierarchy { root: "Root".to_string(), bones: target_bones_shallow };

        let source_map = build_bone_map(&source_skel);
        let deep_map = build_bone_map(&deep_skel);
        let shallow_map = build_bone_map(&shallow_skel);
        let mapping = HashMap::new();

        let score_deep = topology_score(
            source_map["Root"], deep_map["Root"],
            &source_map, &deep_map, &mapping, 3, 3,
        );

        let score_shallow = topology_score(
            source_map["Root"], shallow_map["Root"],
            &source_map, &shallow_map, &mapping, 3, 1,
        );

        assert!(score_deep > score_shallow,
            "Similar subtree size score ({score_deep}) should be higher than different ({score_shallow})");
    }

    #[test]
    fn test_topology_combined_score_weights() {
        let source_bones = vec![
            bone("Root", None, vec!["A"], 0),
            bone("A", Some("Root"), vec![], 1),
        ];
        let target_bones = vec![
            bone("TRoot", None, vec!["B"], 0),
            bone("B", Some("TRoot"), vec![], 1),
        ];
        let source_skel = SkeletonHierarchy { root: "Root".to_string(), bones: source_bones };
        let target_skel = SkeletonHierarchy { root: "TRoot".to_string(), bones: target_bones };
        let source_map = build_bone_map(&source_skel);
        let target_map = build_bone_map(&target_skel);

        let mut mapping = HashMap::new();
        mapping.insert("Root".to_string(), "TRoot".to_string());

        let score = topology_score(
            source_map["A"], target_map["B"],
            &source_map, &target_map, &mapping, 1, 1,
        );

        assert!((score - 1.0).abs() < 0.001,
            "Perfect match on all components should yield 1.0, got {score}");
    }

    #[test]
    fn test_count_descendants() {
        let bones = vec![
            bone("Root", None, vec!["A", "B"], 0),
            bone("A", Some("Root"), vec!["C", "D"], 1),
            bone("B", Some("Root"), vec![], 1),
            bone("C", Some("A"), vec![], 2),
            bone("D", Some("A"), vec!["E"], 2),
            bone("E", Some("D"), vec![], 3),
        ];
        let skel = SkeletonHierarchy { root: "Root".to_string(), bones };
        let bone_map = build_bone_map(&skel);

        assert_eq!(count_descendants("Root", &bone_map), 5);
        assert_eq!(count_descendants("A", &bone_map), 3);
        assert_eq!(count_descendants("B", &bone_map), 0);
        assert_eq!(count_descendants("D", &bone_map), 1);
        assert_eq!(count_descendants("E", &bone_map), 0);
    }

    #[test]
    fn test_is_unmappable_subtree() {
        let source_bones = vec![
            bone("Hand", None, vec!["Finger1", "Finger2", "Finger3"], 0),
            bone("Finger1", Some("Hand"), vec![], 1),
            bone("Finger2", Some("Hand"), vec![], 1),
            bone("Finger3", Some("Hand"), vec![], 1),
        ];
        let target_bones = vec![
            bone("Hand", None, vec![], 0),
        ];
        let source_skel = SkeletonHierarchy { root: "Hand".to_string(), bones: source_bones };
        let target_skel = SkeletonHierarchy { root: "Hand".to_string(), bones: target_bones };
        let source_map = build_bone_map(&source_skel);
        let target_map = build_bone_map(&target_skel);

        assert!(is_unmappable_subtree(
            source_map["Hand"], target_map["Hand"],
            &source_map, &target_map,
        ));

        let target_bones_with_children = vec![
            bone("Hand", None, vec!["F1", "F2", "F3"], 0),
            bone("F1", Some("Hand"), vec![], 1),
            bone("F2", Some("Hand"), vec![], 1),
            bone("F3", Some("Hand"), vec![], 1),
        ];
        let target_skel2 = SkeletonHierarchy { root: "Hand".to_string(), bones: target_bones_with_children };
        let target_map2 = build_bone_map(&target_skel2);

        assert!(!is_unmappable_subtree(
            source_map["Hand"], target_map2["Hand"],
            &source_map, &target_map2,
        ));
    }

    #[test]
    fn test_suggest_mapping_simple() {
        let source = SkeletonHierarchy {
            root: "mixamorig:Hips".to_string(),
            bones: vec![
                BoneNode { name: "mixamorig:Hips".to_string(), parent: None, children: vec!["mixamorig:Spine".to_string()], depth: 0 },
                BoneNode { name: "mixamorig:Spine".to_string(), parent: Some("mixamorig:Hips".to_string()), children: vec![], depth: 1 },
            ],
        };
        let target = SkeletonHierarchy {
            root: "Hips".to_string(),
            bones: vec![
                BoneNode { name: "Hips".to_string(), parent: None, children: vec!["Spine".to_string()], depth: 0 },
                BoneNode { name: "Spine".to_string(), parent: Some("Hips".to_string()), children: vec![], depth: 1 },
            ],
        };

        let result = suggest_mapping(&source, &target);
        assert_eq!(result.mappings.get("mixamorig:Hips"), Some(&"Hips".to_string()));
        assert_eq!(result.mappings.get("mixamorig:Spine"), Some(&"Spine".to_string()));
    }
}
