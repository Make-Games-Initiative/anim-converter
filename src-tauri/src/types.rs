use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum AnimationFormat {
    Fbx,
    Gltf,
    Glb,
    Bvh,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimationFileInfo {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    pub subfolder: String,
    pub format: AnimationFormat,
    pub file_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoneNode {
    pub name: String,
    pub parent: Option<String>,
    pub children: Vec<String>,
    pub depth: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkeletonHierarchy {
    pub bones: Vec<BoneNode>,
    pub root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoneMappingEntry {
    pub source: String,
    pub target: String,
    pub confidence: f64,
    pub match_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoneMapping {
    pub source_scheme: String,
    pub target_scheme: String,
    pub entries: Vec<BoneMappingEntry>,
    pub mappings: HashMap<String, String>,
}
