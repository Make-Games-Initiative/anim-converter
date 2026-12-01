/**
 * Export a single GLB file containing the model with all assigned
 * animations embedded as named clips matching the animation slot names.
 *
 * Uses Babylon.js NullEngine (headless) + GLTF2Export from @babylonjs/serializers,
 * so the exported GLB round-trips cleanly through Babylon.js-based glTF importers.
 */
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import { Scene } from "@babylonjs/core/scene.js";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup.js";
import "@babylonjs/core/Animations/index.js";
import "@babylonjs/loaders/glTF/index.js";
import { GLTF2Export } from "@babylonjs/serializers/glTF/index.js";
import { invoke } from "@tauri-apps/api/core";
import type { SlotAssignment } from "../types";

export interface ExportOptions {
  modelPath: string;
  slotAssignments: SlotAssignment[];
  boneMapping: Record<string, string> | null;
  rootBoneName: string | null;
  onProgress?: (message: string) => void;
}

/**
 * Load a file into a Babylon scene. FBX files are converted via THREE.js first.
 */
async function loadFileIntoScene(
  path: string,
  scene: Scene,
  prefix: string,
): Promise<{ rootNodes: TransformNode[]; animationGroups: AnimationGroup[] }> {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const assetUrl = `asset://localhost/${encodeURIComponent(path)}`;

  let url: string;

  if (ext === "fbx") {
    // Convert FBX→GLB via FBX2glTF sidecar
    const glbPath = await invoke<string>("convert_fbx_to_glb", { fbxPath: path });
    url = `asset://localhost/${encodeURIComponent(glbPath)}`;
  } else {
    url = assetUrl;
  }

  const container = await SceneLoader.LoadAssetContainerAsync(
    "",
    url,
    scene,
  );

  const instance = container.instantiateModelsToScene(
    (name) => `${prefix}_${name}`,
    false,
  );

  return {
    rootNodes: instance.rootNodes as TransformNode[],
    animationGroups: instance.animationGroups,
  };
}

/**
 * Center model using bone positions (feet at Y=0, centered in XZ).
 */
function centerModel(root: TransformNode): void {
  root.computeWorldMatrix(true);
  const nodes = root.getChildTransformNodes(false);

  let minY = Infinity;
  let sumX = 0, sumZ = 0;
  let count = 0;

  for (const n of nodes) {
    n.computeWorldMatrix(true);
    const pos = n.absolutePosition;
    if (pos.y < minY) minY = pos.y;
    sumX += pos.x;
    sumZ += pos.z;
    count++;
  }

  if (count > 0 && isFinite(minY)) {
    root.position.x -= sumX / count;
    root.position.y -= minY;
    root.position.z -= sumZ / count;
  }
}

/**
 * Retarget an animation group's targeted animations to the model's bones
 * using the provided bone name mapping.
 */
function retargetAnimGroup(
  animGroup: AnimationGroup,
  mapping: Record<string, string>,
  modelRoot: TransformNode,
): void {
  // Build name→node lookup from model
  const nodeMap = new Map<string, TransformNode>();
  modelRoot.getChildTransformNodes(false).forEach((n) => {
    // Map both with and without prefix
    const cleanName = n.name.replace(/^model_/, "");
    nodeMap.set(cleanName, n);
    nodeMap.set(n.name, n);
  });

  const toRemove: import("@babylonjs/core").Animation[] = [];

  for (const ta of animGroup.targetedAnimations) {
    const sourceName = ta.target?.name?.replace(/^anim_/, "") ?? "";
    const targetName = mapping[sourceName] ?? sourceName;
    const targetNode = nodeMap.get(targetName) ?? nodeMap.get(`model_${targetName}`);
    if (targetNode) {
      ta.target = targetNode;
    } else {
      toRemove.push(ta.animation);
    }
  }

  for (const anim of toRemove) {
    animGroup.removeTargetedAnimation(anim);
  }
}

/**
 * Strip position (translation) keyframes from the root bone in an animation group.
 * This pins the character in place — rotation and scale are kept.
 */
function stripRootMotion(
  animGroup: AnimationGroup,
  rootBoneName: string,
): void {
  const toRemove: import("@babylonjs/core").Animation[] = [];

  for (const ta of animGroup.targetedAnimations) {
    const targetName = ta.target?.name?.replace(/^(model_|anim_)/, "") ?? "";
    const isRoot = targetName === rootBoneName
      || targetName === `model_${rootBoneName}`
      || targetName === `anim_${rootBoneName}`;
    if (isRoot && ta.animation.targetProperty === "position") {
      toRemove.push(ta.animation);
    }
  }

  for (const anim of toRemove) {
    animGroup.removeTargetedAnimation(anim);
  }
}

export async function exportCharacterGlb(options: ExportOptions): Promise<ArrayBuffer> {
  const { modelPath, slotAssignments, boneMapping, rootBoneName, onProgress } = options;

  const assigned = slotAssignments.filter((sa) => sa.animationPath !== null);
  if (assigned.length === 0) {
    throw new Error("No animations assigned to any slot");
  }

  // Create headless engine for export (no canvas needed)
  const engine = new NullEngine();
  const scene = new Scene(engine);

  try {
    // 1. Load base model
    onProgress?.("Loading base model...");
    const model = await loadFileIntoScene(modelPath, scene, "model");
    const modelRoot = model.rootNodes[0];

    // Stop any embedded model animations
    for (const ag of model.animationGroups) {
      ag.stop();
      ag.dispose();
    }

    // 2. Center model
    onProgress?.("Centering model...");
    centerModel(modelRoot);

    // 3. Load each animation, remap, rename to slot name
    for (const sa of assigned) {
      if (!sa.animationPath) continue;
      onProgress?.(`Loading animation: ${sa.animationName ?? sa.slot}...`);

      const anim = await loadFileIntoScene(sa.animationPath, scene, "anim");

      // Pick the animation group with the most tracks (some GLBs have empty placeholder groups)
      let animGroup: AnimationGroup | null = null;
      for (const ag of anim.animationGroups) {
        if (!animGroup || ag.targetedAnimations.length > animGroup.targetedAnimations.length) {
          animGroup = ag;
        }
      }

      if (animGroup) {

        // Remap bones
        if (boneMapping) {
          retargetAnimGroup(animGroup, boneMapping, modelRoot);
        }

        // Strip root motion if disabled for this slot
        if (!sa.rootMotion && rootBoneName) {
          stripRootMotion(animGroup, rootBoneName);
        }

        // Rename to slot name
        animGroup.name = sa.slot;
      }

      // Dispose the animation's root nodes (we only need the animation data on the model)
      for (const root of anim.rootNodes) {
        root.dispose(false, true);
      }
    }

    // 4. Export as GLB
    onProgress?.("Exporting GLB...");
    const glbData = await GLTF2Export.GLBAsync(scene, "character", {
      removeNoopRootNodes: true,
    });

    const glbFile = glbData.glTFFiles["character.glb"];
    if (!glbFile) {
      throw new Error("Export produced no GLB file");
    }

    onProgress?.("Export complete");

    // GLTF2Export returns File objects or ArrayBuffers depending on context
    if (glbFile instanceof ArrayBuffer) {
      return glbFile;
    }
    if (glbFile instanceof Blob) {
      return await glbFile.arrayBuffer();
    }
    // Fallback: string or other — convert to buffer
    const encoder = new TextEncoder();
    return encoder.encode(String(glbFile)).buffer as ArrayBuffer;
  } finally {
    scene.dispose();
    engine.dispose();
  }
}
