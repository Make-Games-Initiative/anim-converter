/**
 * Babylon.js viewport scene for the animation-converter.
 * Imperative Babylon.js scene wrapper (engine, camera, lights, model and animation playback).
 */
import {
  Engine,
  Scene,
  ArcRotateCamera,
  HemisphericLight,
  DirectionalLight,
  Vector3,
  Color3,
  Color4,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  SceneLoader,
} from "@babylonjs/core";
import type { AssetContainer, AnimationGroup, AbstractMesh } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { invoke } from "@tauri-apps/api/core";
import type { BoneNode, SkeletonHierarchy } from "../types";

export class ViewportScene {
  private engine!: Engine;
  private scene!: Scene;
  private camera!: ArcRotateCamera;
  private canvas: HTMLCanvasElement;

  // Current model state
  private modelContainer: AssetContainer | null = null;
  private modelRoot: TransformNode | null = null;
  private modelMeshes: AbstractMesh[] = [];

  // Current animation state
  private animContainer: AssetContainer | null = null;
  private currentAnimGroup: AnimationGroup | null = null;
  private remappedAnimGroup: AnimationGroup | null = null;
  private lastMapping: Record<string, string> | null = null;
  private lastRootBoneName: string | null = null;

  private constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  static async create(canvas: HTMLCanvasElement): Promise<ViewportScene> {
    const instance = new ViewportScene(canvas);
    instance.initEngine();
    return instance;
  }

  private initEngine(): void {
    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: true,
      stencil: true,
      powerPreference: "high-performance",
    });

    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.1, 0.1, 0.18, 1);

    // Camera — orbit controls built-in
    this.camera = new ArcRotateCamera(
      "cam",
      -Math.PI / 4,
      Math.PI / 3,
      5,
      new Vector3(0, 0.75, 0),
      this.scene,
    );
    this.camera.attachControl(this.canvas, true);
    this.camera.lowerRadiusLimit = 1;
    this.camera.upperRadiusLimit = 20;
    this.camera.wheelPrecision = 30;
    this.camera.minZ = 0.05;

    // Lighting
    const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.6;
    hemi.groundColor = new Color3(0.2, 0.2, 0.25);

    const sun = new DirectionalLight("sun", new Vector3(5, -10, -5).normalize(), this.scene);
    sun.intensity = 1.0;

    const fill = new DirectionalLight("fill", new Vector3(-5, -5, 5).normalize(), this.scene);
    fill.intensity = 0.3;

    // Grid floor
    this.buildGrid();

    // Root-motion cancellation: reset modelRoot position each frame
    this.scene.registerBeforeRender(() => {
      if (this.modelRoot) {
        this.modelRoot.position.set(0, 0, 0);
      }
    });

    // Render loop
    this.engine.runRenderLoop(() => {
      this.scene.render();
    });

    // Handle resize
    const resizeHandler = () => this.engine.resize(true);
    window.addEventListener("resize", resizeHandler);
    this.scene.onDisposeObservable.addOnce(() => {
      window.removeEventListener("resize", resizeHandler);
    });
  }

  private buildGrid(): void {
    const ground = MeshBuilder.CreateGround(
      "grid",
      { width: 10, height: 10, subdivisions: 1 },
      this.scene,
    );
    const mat = new StandardMaterial("gridMat", this.scene);
    mat.diffuseColor = new Color3(0.12, 0.12, 0.15);
    mat.specularColor = new Color3(0, 0, 0);
    mat.emissiveColor = new Color3(0.05, 0.05, 0.07);
    mat.freeze();
    ground.material = mat;
    ground.isPickable = false;
    ground.position.y = -0.001;

    // Grid lines
    const lines: Vector3[][] = [];
    for (let i = -5; i <= 5; i++) {
      lines.push([new Vector3(i, 0, -5), new Vector3(i, 0, 5)]);
      lines.push([new Vector3(-5, 0, i), new Vector3(5, 0, i)]);
    }
    const gridLines = MeshBuilder.CreateLineSystem(
      "gridLines",
      { lines },
      this.scene,
    );
    gridLines.color = new Color3(0.25, 0.25, 0.3);
    gridLines.isPickable = false;
  }

  // === Model Loading ===

  /**
   * Load a model from a URL (supports GLB, GLTF, FBX).
   * FBX files are converted to GLB via the bundled FBX2glTF sidecar binary.
   */
  async loadModel(url: string): Promise<SkeletonHierarchy | null> {
    this.disposeCurrentModel();

    const ext = url.split(".").pop()?.toLowerCase() ?? "";

    let loadUrl: string;
    if (ext === "fbx") {
      const rawPath = decodeURIComponent(url.replace("asset://localhost/", ""));
      const glbPath = await invoke<string>("convert_fbx_to_glb", { fbxPath: rawPath });
      loadUrl = `asset://localhost/${encodeURIComponent(glbPath)}`;
    } else {
      loadUrl = url;
    }

    const container = await SceneLoader.LoadAssetContainerAsync(
      "",
      loadUrl,
      this.scene,
    );

    return this.setupModel(container);
  }

  /**
   * Load a model from a GLB ArrayBuffer.
   */
  async loadModelFromBuffer(buffer: ArrayBuffer): Promise<SkeletonHierarchy | null> {
    this.disposeCurrentModel();

    const blob = new Blob([buffer], { type: "model/gltf-binary" });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const container = await SceneLoader.LoadAssetContainerAsync(
        "",
        objectUrl,
        this.scene,
        undefined,
        ".glb",
      );
      return this.setupModel(container);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  private setupModel(container: AssetContainer): SkeletonHierarchy | null {
    this.modelContainer = container;

    // Add textures to scene
    for (const tex of container.textures) {
      if (this.scene.textures.indexOf(tex) === -1) {
        this.scene.textures.push(tex);
      }
    }

    const instance = container.instantiateModelsToScene(
      (name) => `model_${name}`,
      false,
    );

    const modelRoot = instance.rootNodes[0] as TransformNode;
    this.modelRoot = modelRoot;
    this.modelMeshes = modelRoot.getChildMeshes(false);

    for (const m of this.modelMeshes) {
      m.alwaysSelectAsActiveMesh = true;
      if (m.material) {
        m.material.backFaceCulling = false;
      }
    }

    // DO NOT touch __root__'s transform — it handles glTF coordinate conversion
    // (scale.z=-1 + rotation). Instead, measure bones in world space and apply
    // our centering/scaling on a wrapper node above __root__.
    this.autoCenterModel(modelRoot, 2.0);

    // Stop any embedded animations
    for (const ag of instance.animationGroups) {
      ag.stop();
    }

    // Extract skeleton
    return this.extractSkeleton(modelRoot);
  }

  private autoCenterModel(root: TransformNode, targetHeight: number): void {
    // Measure bone positions in world space (includes __root__'s coordinate conversion)
    root.computeWorldMatrix(true);
    const childNodes = root.getChildTransformNodes(false);

    let minY = Infinity, maxY = -Infinity;
    let sumX = 0, sumZ = 0;
    let count = 0;

    for (const n of childNodes) {
      n.computeWorldMatrix(true);
      const pos = n.absolutePosition;
      if (pos.y < minY) minY = pos.y;
      if (pos.y > maxY) maxY = pos.y;
      sumX += pos.x;
      sumZ += pos.z;
      count++;
    }

    if (count === 0 || !isFinite(minY)) return;

    const height = maxY - minY;
    if (height < 0.01) return;

    const normalizeScale = targetHeight / height;
    const centerX = sumX / count;
    const centerZ = sumZ / count;

    // Apply scale + centering on a WRAPPER node above __root__.
    // Never modify __root__'s own transform — it handles glTF coordinate conversion.
    const wrapper = new TransformNode("model_wrapper", root.getScene());
    root.parent = wrapper;
    wrapper.scaling.set(normalizeScale, normalizeScale, normalizeScale);
    wrapper.position.set(
      -centerX * normalizeScale,
      -minY * normalizeScale,
      -centerZ * normalizeScale,
    );
  }

  // === Animation Loading ===

  /**
   * Load an animation file and extract its skeleton.
   * The animation is not played until applyBoneMapping is called.
   */
  async loadAnimation(url: string): Promise<SkeletonHierarchy | null> {
    this.disposeCurrentAnimation();

    const ext = url.split(".").pop()?.toLowerCase() ?? "";

    let container: AssetContainer;

    if (ext === "fbx") {
      // Convert FBX→GLB via FBX2glTF sidecar
      const rawPath = decodeURIComponent(url.replace("asset://localhost/", ""));
      const glbPath = await invoke<string>("convert_fbx_to_glb", { fbxPath: rawPath });
      const glbUrl = `asset://localhost/${encodeURIComponent(glbPath)}`;
      container = await SceneLoader.LoadAssetContainerAsync(
        "",
        glbUrl,
        this.scene,
      );
    } else {
      container = await SceneLoader.LoadAssetContainerAsync(
        "",
        url,
        this.scene,
      );
    }

    this.animContainer = container;

    // Extract skeleton from the animation file
    const instance = container.instantiateModelsToScene(
      (name) => `anim_${name}`,
      false,
    );

    // Get the animation group with the most tracks (some GLBs have empty placeholder groups)
    let bestGroup: AnimationGroup | null = null;
    for (const ag of instance.animationGroups) {
      if (!bestGroup || ag.targetedAnimations.length > bestGroup.targetedAnimations.length) {
        bestGroup = ag;
      }
      ag.stop();
    }
    this.currentAnimGroup = bestGroup;

    // Extract skeleton for bone matching
    const skeleton = this.extractSkeleton(instance.rootNodes[0] as TransformNode);

    // Dispose the instantiated nodes (we only need the animation data)
    for (const root of instance.rootNodes) {
      root.dispose(false, true);
    }

    return skeleton;
  }

  /**
   * Apply bone mapping and start playing the animation on the model.
   */
  applyBoneMapping(mapping: Record<string, string>, rootMotion = true, rootBoneName?: string): void {
    if (!this.currentAnimGroup || !this.modelRoot) return;

    // Dispose previous remapped animation
    this.remappedAnimGroup?.stop();
    this.remappedAnimGroup?.dispose();
    this.remappedAnimGroup = null;

    // Build name→node lookup from the model
    const nodeMap = new Map<string, TransformNode>();
    this.modelRoot.getChildTransformNodes(false).forEach((n) => {
      // Strip the "model_" prefix we added during instantiation
      const cleanName = n.name.replace(/^model_/, "");
      nodeMap.set(cleanName, n);
      nodeMap.set(n.name, n); // Also map with prefix
    });

    // Clone the animation group and retarget
    const remapped = this.currentAnimGroup.clone(`remapped_${this.currentAnimGroup.name}`);

    // Retarget each animation to the model's bones via the mapping
    const toRemove: import("@babylonjs/core").Animation[] = [];
    for (const ta of remapped.targetedAnimations) {
      // Get the source bone name (strip anim_ prefix)
      const sourceName = ta.target?.name?.replace(/^anim_/, "") ?? "";

      const targetName = mapping[sourceName] ?? sourceName;
      const targetNode = nodeMap.get(targetName) ?? nodeMap.get(`model_${targetName}`);
      if (targetNode) {
        ta.target = targetNode;
      } else {
        toRemove.push(ta.animation);
      }
    }

    // Strip root bone position tracks when root motion is disabled
    if (!rootMotion && rootBoneName) {
      for (const ta of remapped.targetedAnimations) {
        if (ta.animation.targetProperty === "position") {
          const name = ta.target?.name?.replace(/^(model_|anim_)/, "") ?? "";
          if (name === rootBoneName) {
            toRemove.push(ta.animation);
          }
        }
      }
    }

    for (const anim of toRemove) {
      remapped.removeTargetedAnimation(anim);
    }

    this.lastMapping = mapping;
    this.lastRootBoneName = rootBoneName ?? null;
    this.remappedAnimGroup = remapped;
    remapped.start(true, 1.0, remapped.from, remapped.to, false);
  }

  /**
   * Re-apply the current bone mapping with a new root motion setting.
   */
  setRootMotion(rootMotion: boolean): void {
    if (this.lastMapping) {
      this.applyBoneMapping(this.lastMapping, rootMotion, this.lastRootBoneName ?? undefined);
    }
  }

  // === Playback Controls ===

  setPlaying(playing: boolean): void {
    const group = this.remappedAnimGroup ?? this.currentAnimGroup;
    if (!group) return;

    if (playing) {
      if (group.isPlaying) {
        group.speedRatio = group.speedRatio || 1;
      } else {
        group.start(true, 1.0, group.from, group.to, false);
      }
    } else {
      group.pause();
    }
  }

  setPlaybackSpeed(speed: number): void {
    const group = this.remappedAnimGroup ?? this.currentAnimGroup;
    if (group) {
      group.speedRatio = speed;
    }
  }

  // === Skeleton Extraction ===

  private extractSkeleton(root: TransformNode): SkeletonHierarchy | null {
    const bones: BoneNode[] = [];
    const visited = new Set<string>();

    // Non-bone structural nodes that FBX2glTF or glTF loaders inject
    const SKIP_NAMES = new Set(["rootnode", "armature", "__root__"]);

    function isSkipNode(name: string): boolean {
      const lower = name.toLowerCase();
      if (SKIP_NAMES.has(lower)) return true;
      // Mesh geometry nodes (e.g. "geometry_0.001")
      if (lower.startsWith("geometry")) return true;
      return false;
    }

    function isEndBone(name: string, node: TransformNode): boolean {
      // FBX2glTF leaf terminators like "LeftHandThumb4_end"
      return name.endsWith("_end") && node.getChildren(undefined, true).length === 0;
    }

    function traverse(node: TransformNode, depth: number, parentName: string | null) {
      const cleanName = node.name.replace(/^(model_|anim_|test_)/, "");

      if (visited.has(cleanName)) return;
      visited.add(cleanName);

      // Skip non-bone nodes — but still recurse into their children
      if (isSkipNode(cleanName) || isEndBone(cleanName, node)) {
        for (const child of node.getChildren(undefined, true)) {
          if (child instanceof TransformNode) {
            traverse(child, depth, parentName);
          }
        }
        return;
      }

      const childNames: string[] = [];
      for (const child of node.getChildren(undefined, true)) {
        if (child instanceof TransformNode) {
          const childClean = child.name.replace(/^(model_|anim_|test_)/, "");
          if (!isSkipNode(childClean) && !isEndBone(childClean, child)) {
            childNames.push(childClean);
          }
        }
      }

      bones.push({
        name: cleanName,
        parent: parentName,
        children: childNames,
        depth,
      });

      for (const child of node.getChildren(undefined, true)) {
        if (child instanceof TransformNode) {
          traverse(child, depth + 1, cleanName);
        }
      }
    }

    for (const child of root.getChildren(undefined, true)) {
      if (child instanceof TransformNode) {
        traverse(child, 0, null);
      }
    }

    if (bones.length === 0) return null;

    return {
      bones,
      root: bones[0].name,
    };
  }

  // === Cleanup ===

  private disposeCurrentModel(): void {
    this.disposeCurrentAnimation();

    if (this.modelRoot) {
      this.modelRoot.dispose(false, true);
      this.modelRoot = null;
    }
    this.modelMeshes = [];

    if (this.modelContainer) {
      this.modelContainer.dispose();
      this.modelContainer = null;
    }
  }

  private disposeCurrentAnimation(): void {
    this.remappedAnimGroup?.stop();
    this.remappedAnimGroup?.dispose();
    this.remappedAnimGroup = null;

    this.currentAnimGroup?.stop();
    this.currentAnimGroup = null;

    if (this.animContainer) {
      this.animContainer.dispose();
      this.animContainer = null;
    }
  }

  dispose(): void {
    this.disposeCurrentModel();
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
