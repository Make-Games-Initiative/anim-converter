import { useState, useCallback, useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { AppStoreContext } from './store';
import type { AppStore } from './store';
import type {
  AnimationFileInfo,
  AppMode,
  BoneMapping,
  CombatAnimSlot,
  SkeletonHierarchy,
  SlotAssignment,
  SessionState,
} from './types';
import { COMBAT_ANIM_SLOTS } from './types';
import Toolbar from './components/Toolbar';
import AnimationBrowser from './components/AnimationBrowser';
import SlotAssignmentPanel from './components/SlotAssignmentPanel';
import Viewport3D from './components/Viewport3D';
import AnimationControls from './components/AnimationControls';
import BoneMappingPanel from './components/BoneMappingPanel';
import ExportButton from './components/ExportButton';
import './App.css';

function makeEmptySlotAssignments(): SlotAssignment[] {
  return COMBAT_ANIM_SLOTS.map((slot) => ({
    slot,
    animationPath: null,
    animationName: null,
    rootMotion: true,
  }));
}

function App() {
  const [modelPath, setModelPath] = useState<string | null>(null);
  const [modelSkeleton, setModelSkeleton] = useState<SkeletonHierarchy | null>(null);
  const [animationFolder, setAnimationFolder] = useState<string | null>(null);
  const [animationFiles, setAnimationFiles] = useState<AnimationFileInfo[]>([]);
  const [boneMapping, setBoneMapping] = useState<BoneMapping | null>(null);
  const [selectedAnimation, setSelectedAnimation] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  // Character mode state
  const [mode, setMode] = useState<AppMode>('standard');
  const [slotAssignments, setSlotAssignments] = useState<SlotAssignment[]>(makeEmptySlotAssignments);
  const [previewingSlot, setPreviewingSlot] = useState<CombatAnimSlot | null>(null);

  // Restore session on app mount
  useEffect(() => {
    invoke<SessionState>('load_session')
      .then(async (session) => {
        if (session.modelPath) {
          const assetUrl = `asset://localhost/${encodeURIComponent(session.modelPath)}`;
          setModelPath(assetUrl);
        }
        if (session.animationFolder) {
          setAnimationFolder(session.animationFolder);
          try {
            const files = await invoke<AnimationFileInfo[]>('scan_animation_folder', {
              path: session.animationFolder,
            });
            setAnimationFiles(files);
          } catch (err) {
            console.warn('Failed to restore animation folder:', err);
          }
        }
      })
      .catch((err) => console.warn('Failed to load session:', err));
  }, []);

  // Refs for keyboard handler to access latest state without re-registering
  const animationFilesRef = useRef(animationFiles);
  const selectedAnimationRef = useRef(selectedAnimation);
  const isPlayingRef = useRef(isPlaying);
  const modeRef = useRef(mode);
  animationFilesRef.current = animationFiles;
  selectedAnimationRef.current = selectedAnimation;
  isPlayingRef.current = isPlaying;
  modeRef.current = mode;

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept when typing in input/select elements
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying(!isPlayingRef.current);
      } else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        // Arrow nav only in standard mode
        if (modeRef.current !== 'standard') return;
        e.preventDefault();
        const files = animationFilesRef.current;
        if (files.length === 0) return;

        const currentPath = selectedAnimationRef.current;
        const currentIdx = currentPath
          ? files.findIndex((f) => f.path === currentPath)
          : -1;

        let nextIdx: number;
        if (e.code === 'ArrowDown') {
          nextIdx = currentIdx < files.length - 1 ? currentIdx + 1 : 0;
        } else {
          nextIdx = currentIdx > 0 ? currentIdx - 1 : files.length - 1;
        }
        setSelectedAnimation(files[nextIdx].path);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const assignSlot = useCallback((slot: CombatAnimSlot, path: string, name: string) => {
    setSlotAssignments((prev) =>
      prev.map((sa) =>
        sa.slot === slot ? { ...sa, animationPath: path, animationName: name } : sa
      )
    );
  }, []);

  const clearSlot = useCallback((slot: CombatAnimSlot) => {
    setSlotAssignments((prev) =>
      prev.map((sa) =>
        sa.slot === slot ? { ...sa, animationPath: null, animationName: null } : sa
      )
    );
  }, []);

  const toggleRootMotion = useCallback((slot: CombatAnimSlot) => {
    setSlotAssignments((prev) =>
      prev.map((sa) =>
        sa.slot === slot ? { ...sa, rootMotion: !sa.rootMotion } : sa
      )
    );
  }, []);

  const store: AppStore = {
    modelPath,
    modelSkeleton,
    setModelPath: useCallback((p: string | null) => setModelPath(p), []),
    setModelSkeleton: useCallback((s: SkeletonHierarchy | null) => setModelSkeleton(s), []),
    animationFolder,
    animationFiles,
    setAnimationFolder: useCallback((f: string | null) => setAnimationFolder(f), []),
    setAnimationFiles: useCallback((files: AnimationFileInfo[]) => setAnimationFiles(files), []),
    boneMapping,
    setBoneMapping: useCallback((m: BoneMapping | null) => setBoneMapping(m), []),
    selectedAnimation,
    isPlaying,
    playbackSpeed,
    setSelectedAnimation: useCallback((p: string | null) => setSelectedAnimation(p), []),
    setIsPlaying: useCallback((p: boolean) => setIsPlaying(p), []),
    setPlaybackSpeed: useCallback((s: number) => setPlaybackSpeed(s), []),
    mode,
    setMode: useCallback((m: AppMode) => setMode(m), []),
    slotAssignments,
    assignSlot,
    clearSlot,
    toggleRootMotion,
    previewingSlot,
    setPreviewingSlot: useCallback((s: CombatAnimSlot | null) => setPreviewingSlot(s), []),
  };

  return (
    <AppStoreContext.Provider value={store}>
      <div className="app-layout">
        <Toolbar />
        <div className="app-main">
          {mode === 'standard' ? (
            <AnimationBrowser />
          ) : (
            <SlotAssignmentPanel />
          )}
          <div className="viewport-container">
            <Viewport3D />
          </div>
        </div>
        <BoneMappingPanel />
        {mode === 'character' && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            padding: '6px 12px',
            background: '#16213e',
            borderTop: '1px solid #0f3460',
          }}>
            <ExportButton />
          </div>
        )}
        <AnimationControls />
      </div>
    </AppStoreContext.Provider>
  );
}

export default App;
