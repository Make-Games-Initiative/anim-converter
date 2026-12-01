import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { useAppStore } from '../store';
import type { AnimationFileInfo, SessionState } from '../types';

/** Save current session state (model path + animation folder) to disk */
function saveSession(modelPath: string | null, animationFolder: string | null) {
  const session: SessionState = { modelPath, animationFolder };
  invoke('save_session', { session }).catch((err) =>
    console.warn('Failed to save session:', err)
  );
}

export default function Toolbar() {
  const store = useAppStore();
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoadModel = async () => {
    try {
      const file = await open({
        multiple: false,
        filters: [
          { name: 'Model Files', extensions: ['glb', 'gltf', 'fbx'] },
        ],
      });
      if (file) {
        setError(null);
        setIsLoadingModel(true);
        const assetUrl = `asset://localhost/${encodeURIComponent(file)}`;
        store.setModelPath(assetUrl);
        saveSession(file, store.animationFolder);
        setTimeout(() => setIsLoadingModel(false), 500);
      }
    } catch (err) {
      setError(`Failed to open model: ${err}`);
      setIsLoadingModel(false);
    }
  };

  const handleSelectFolder = async () => {
    try {
      const folder = await open({
        directory: true,
        multiple: false,
      });
      if (folder) {
        setError(null);
        setIsScanning(true);
        store.setAnimationFolder(folder);
        const files = await invoke<AnimationFileInfo[]>('scan_animation_folder', {
          path: folder,
        });
        store.setAnimationFiles(files);
        setIsScanning(false);
        // Save session with the raw model path extracted from the asset URL
        const rawModelPath = store.modelPath
          ? decodeURIComponent(store.modelPath.replace('asset://localhost/', ''))
          : null;
        saveSession(rawModelPath, folder);
      }
    } catch (err) {
      setError(`Failed to scan folder: ${err}`);
      setIsScanning(false);
    }
  };

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      padding: '8px 12px',
      background: '#16213e',
      borderBottom: '1px solid #0f3460',
      height: '40px',
      flexShrink: 0,
    }}>
      <button
        onClick={handleLoadModel}
        disabled={isLoadingModel}
        style={{
          ...buttonStyle,
          opacity: isLoadingModel ? 0.6 : 1,
          cursor: isLoadingModel ? 'wait' : 'pointer',
        }}
      >
        {isLoadingModel ? 'Loading...' : 'Load Model'}
      </button>
      <button
        onClick={handleSelectFolder}
        disabled={isScanning}
        style={{
          ...buttonStyle,
          opacity: isScanning ? 0.6 : 1,
          cursor: isScanning ? 'wait' : 'pointer',
        }}
      >
        {isScanning ? 'Scanning...' : 'Select Animation Folder'}
      </button>
      {store.modelPath && !isLoadingModel && (
        <span style={{ color: '#a0a0a0', fontSize: '12px', marginLeft: '8px' }}>
          Model loaded
        </span>
      )}
      {isScanning && (
        <span style={{ color: '#6ea8d8', fontSize: '12px', marginLeft: '8px' }}>
          Scanning for animation files...
        </span>
      )}
      {store.animationFiles.length > 0 && !isScanning && (
        <span style={{ color: '#a0a0a0', fontSize: '12px', marginLeft: '8px' }}>
          {store.animationFiles.length} animations found
        </span>
      )}
      {error && (
        <span style={{ color: '#e74c3c', fontSize: '12px', marginLeft: '8px' }}>
          {error}
        </span>
      )}

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Mode toggle */}
      <div style={{ display: 'flex', borderRadius: '4px', overflow: 'hidden', border: '1px solid #1a4a7a' }}>
        <ModeButton
          label="Standard"
          active={store.mode === 'standard'}
          onClick={() => store.setMode('standard')}
        />
        <ModeButton
          label="Character"
          active={store.mode === 'character'}
          onClick={() => store.setMode('character')}
        />
      </div>
    </div>
  );
}

function ModeButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '4px 12px',
        background: active ? '#1a6a3a' : '#0f3460',
        color: active ? '#fff' : '#a0a0a0',
        border: 'none',
        cursor: 'pointer',
        fontSize: '12px',
        fontWeight: active ? 600 : 400,
        transition: 'background 0.15s',
      }}
    >
      {label}
    </button>
  );
}

const buttonStyle: React.CSSProperties = {
  padding: '6px 14px',
  background: '#0f3460',
  color: '#e0e0e0',
  border: '1px solid #1a4a7a',
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '13px',
};
