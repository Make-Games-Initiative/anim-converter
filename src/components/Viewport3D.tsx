import { useRef, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useAppStore } from '../store';
import { ViewportScene } from '../scene/ViewportScene';
import type { BoneMapping } from '../types';

// In-memory bone mapping cache keyed by "sourceFingerprint::targetFingerprint"
const boneMappingCache = new Map<string, BoneMapping>();
let diskCacheLoaded = false;

async function loadDiskCache(): Promise<void> {
  if (diskCacheLoaded) return;
  try {
    const cache = await invoke<Record<string, BoneMapping>>('load_bone_mapping_cache');
    for (const [key, mapping] of Object.entries(cache)) {
      boneMappingCache.set(key, mapping);
    }
    diskCacheLoaded = true;
  } catch (err) {
    console.warn('Failed to load bone mapping cache from disk:', err);
    diskCacheLoaded = true;
  }
}

async function saveToDiskCache(cacheKey: string, mapping: BoneMapping): Promise<void> {
  try {
    await invoke('save_bone_mapping_entry', { cacheKey, mapping });
  } catch (err) {
    console.warn('Failed to save bone mapping to disk cache:', err);
  }
}

let viewportScene: ViewportScene | null = null;

export default function Viewport3D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const store = useAppStore();
  const [isLoadingAnim, setIsLoadingAnim] = useState(false);
  const [animError, setAnimError] = useState<string | null>(null);
  const targetFingerprintRef = useRef<string | null>(null);

  // Scene lifecycle
  useEffect(() => {
    let mounted = true;

    async function init() {
      if (canvasRef.current && !viewportScene) {
        viewportScene = await ViewportScene.create(canvasRef.current);
        if (!mounted) {
          viewportScene.dispose();
          viewportScene = null;
        }
      }
    }

    init();
    return () => {
      mounted = false;
      if (viewportScene) {
        viewportScene.dispose();
        viewportScene = null;
      }
    };
  }, []);

  // Load model when modelPath changes
  useEffect(() => {
    if (!store.modelPath || !viewportScene) return;
    let cancelled = false;

    (async () => {
      try {
        const skeleton = await viewportScene!.loadModel(store.modelPath!);
        if (!cancelled) {
          store.setModelSkeleton(skeleton);
          targetFingerprintRef.current = null;
        }
      } catch (err) {
        console.error('Model load error:', err);
      }
    })();

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.modelPath]);

  // Load animation when selectedAnimation changes
  useEffect(() => {
    const animPath = store.selectedAnimation;
    if (!animPath || !store.modelSkeleton || !viewportScene) {
      return;
    }

    let cancelled = false;
    setIsLoadingAnim(true);
    setAnimError(null);

    const loadAnimation = async () => {
      try {
        await loadDiskCache();
        if (cancelled) return;

        // Load animation file
        const assetUrl = `asset://localhost/${encodeURIComponent(animPath)}`;
        const animSkeleton = await viewportScene!.loadAnimation(assetUrl);
        if (cancelled) return;

        // Compute or retrieve bone mapping
        if (animSkeleton && store.modelSkeleton) {
          try {
            const sourceFingerprint = await invoke<string>('compute_rig_fingerprint', {
              skeleton: animSkeleton,
            });
            if (cancelled) return;

            if (!targetFingerprintRef.current) {
              targetFingerprintRef.current = await invoke<string>('compute_rig_fingerprint', {
                skeleton: store.modelSkeleton,
              });
            }
            if (cancelled) return;

            const cacheKey = `${sourceFingerprint}::${targetFingerprintRef.current}`;

            let mapping = boneMappingCache.get(cacheKey);
            if (!mapping) {
              mapping = await invoke<BoneMapping>('suggest_bone_mapping', {
                sourceSkeleton: animSkeleton,
                targetSkeleton: store.modelSkeleton,
              });
              if (cancelled) return;

              boneMappingCache.set(cacheKey, mapping);
              saveToDiskCache(cacheKey, mapping);
            }

            store.setBoneMapping(mapping);

            // Apply bone mapping to the animation
            if (!cancelled) {
              // Check if previewing a slot with root motion disabled
              const previewSlot = store.previewingSlot;
              const slotRootMotion = previewSlot
                ? store.slotAssignments.find((sa) => sa.slot === previewSlot)?.rootMotion ?? true
                : true;
              viewportScene!.applyBoneMapping(
                mapping.mappings,
                slotRootMotion,
                store.modelSkeleton?.root ?? undefined,
              );
            }
          } catch (err) {
            console.error('Bone mapping error:', err);
          }
        }
      } catch (err) {
        console.error('Animation load error:', err);
        if (!cancelled) {
          setAnimError(`Failed to load animation: ${err instanceof Error ? err.message : err}`);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingAnim(false);
        }
      }
    };

    loadAnimation();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.selectedAnimation, store.modelSkeleton]);

  // React to root motion toggle changes while previewing a slot
  const previewSlotAssignment = store.previewingSlot
    ? store.slotAssignments.find((sa) => sa.slot === store.previewingSlot)
    : null;
  const currentRootMotion = previewSlotAssignment?.rootMotion ?? true;

  useEffect(() => {
    viewportScene?.setRootMotion(currentRootMotion);
  }, [currentRootMotion]);

  // Sync playback state
  useEffect(() => {
    viewportScene?.setPlaying(store.isPlaying);
  }, [store.isPlaying]);

  useEffect(() => {
    viewportScene?.setPlaybackSpeed(store.playbackSpeed);
  }, [store.playbackSpeed]);

  return (
    <div style={{ width: '100%', height: '100%', background: '#1a1a2e', position: 'relative' }}>
      {isLoadingAnim && (
        <div style={{
          position: 'absolute',
          top: '8px',
          right: '8px',
          background: 'rgba(15, 52, 96, 0.9)',
          color: '#e0e0e0',
          padding: '4px 12px',
          borderRadius: '4px',
          fontSize: '12px',
          zIndex: 10,
        }}>
          Loading animation...
        </div>
      )}
      {animError && (
        <div style={{
          position: 'absolute',
          bottom: '8px',
          right: '8px',
          background: 'rgba(231, 76, 60, 0.9)',
          color: '#fff',
          padding: '4px 12px',
          borderRadius: '4px',
          fontSize: '12px',
          zIndex: 10,
          maxWidth: '400px',
        }}>
          {animError}
        </div>
      )}
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', display: 'block', outline: 'none' }}
      />
    </div>
  );
}
