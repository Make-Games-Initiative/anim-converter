import { createContext, useContext } from 'react';
import type { AnimationFileInfo, AppMode, BoneMapping, CombatAnimSlot, SkeletonHierarchy, SlotAssignment } from './types';

export interface AppStore {
  // Model
  modelPath: string | null;
  modelSkeleton: SkeletonHierarchy | null;
  setModelPath: (path: string | null) => void;
  setModelSkeleton: (skeleton: SkeletonHierarchy | null) => void;

  // Animation files
  animationFolder: string | null;
  animationFiles: AnimationFileInfo[];
  setAnimationFolder: (folder: string | null) => void;
  setAnimationFiles: (files: AnimationFileInfo[]) => void;

  // Bone mapping
  boneMapping: BoneMapping | null;
  setBoneMapping: (mapping: BoneMapping | null) => void;

  // Playback
  selectedAnimation: string | null;
  isPlaying: boolean;
  playbackSpeed: number;
  setSelectedAnimation: (path: string | null) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;

  // Character mode
  mode: AppMode;
  setMode: (mode: AppMode) => void;
  slotAssignments: SlotAssignment[];
  assignSlot: (slot: CombatAnimSlot, path: string, name: string) => void;
  clearSlot: (slot: CombatAnimSlot) => void;
  toggleRootMotion: (slot: CombatAnimSlot) => void;
  previewingSlot: CombatAnimSlot | null;
  setPreviewingSlot: (slot: CombatAnimSlot | null) => void;
}

export const AppStoreContext = createContext<AppStore | null>(null);

export function useAppStore(): AppStore {
  const store = useContext(AppStoreContext);
  if (!store) {
    throw new Error('useAppStore must be used within AppStoreProvider');
  }
  return store;
}
