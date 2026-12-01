export interface AnimationFileInfo {
  name: string;
  path: string;
  relativePath: string;
  subfolder: string;
  format: 'fbx' | 'gltf' | 'glb' | 'bvh';
  fileSize: number;
}

export interface BoneNode {
  name: string;
  parent: string | null;
  children: string[];
  depth: number;
}

export interface SkeletonHierarchy {
  bones: BoneNode[];
  root: string;
}

export interface BoneMappingEntry {
  source: string;
  target: string;
  confidence: number;
  matchReasons: string[];
}

export interface BoneMapping {
  sourceScheme: string;
  targetScheme: string;
  entries: BoneMappingEntry[];
  mappings: Record<string, string>;
}

export interface SessionState {
  modelPath: string | null;
  animationFolder: string | null;
}

export type CombatAnimSlot =
  | "idle"
  | "walk"
  | "attack_melee"
  | "attack_ranged"
  | "hit"
  | "death"
  | "buff"
  | "victory";

export const COMBAT_ANIM_SLOTS: CombatAnimSlot[] = [
  "idle", "walk", "attack_melee", "attack_ranged",
  "hit", "death", "buff", "victory",
];

export const REQUIRED_COMBAT_SLOTS: CombatAnimSlot[] = ["idle", "walk", "death"];

export const SLOT_LABELS: Record<CombatAnimSlot, string> = {
  idle: "Idle",
  walk: "Walk",
  attack_melee: "Attack (Melee)",
  attack_ranged: "Attack (Ranged)",
  hit: "Hit Reaction",
  death: "Death",
  buff: "Buff / Heal Cast",
  victory: "Victory",
};

export interface SlotAssignment {
  slot: CombatAnimSlot;
  animationPath: string | null;
  animationName: string | null;
  rootMotion: boolean;
}

export type AppMode = "standard" | "character";

export interface AppState {
  modelPath: string | null;
  modelSkeleton: SkeletonHierarchy | null;
  animationFolder: string | null;
  animationFiles: AnimationFileInfo[];
  boneMapping: BoneMapping | null;
  selectedAnimation: string | null;
  isPlaying: boolean;
  playbackSpeed: number;
  mode: AppMode;
  slotAssignments: SlotAssignment[];
}
