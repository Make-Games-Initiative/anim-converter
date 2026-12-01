import { useState } from 'react';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { useAppStore } from '../store';
import { REQUIRED_COMBAT_SLOTS, SLOT_LABELS } from '../types';
import { exportCharacterGlb } from '../export/exportCharacterGlb';

export default function ExportButton() {
  const store = useAppStore();
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Validate: model loaded + required slots assigned
  const missingRequired = REQUIRED_COMBAT_SLOTS.filter(
    (slot) => !store.slotAssignments.find((sa) => sa.slot === slot)?.animationPath
  );
  const canExport = store.modelPath !== null && missingRequired.length === 0;

  // Extract raw model path from asset URL
  const getRawModelPath = (): string | null => {
    if (!store.modelPath) return null;
    return decodeURIComponent(store.modelPath.replace('asset://localhost/', ''));
  };

  const handleExport = async () => {
    const rawModelPath = getRawModelPath();
    if (!rawModelPath || !canExport) return;

    try {
      setIsExporting(true);
      setError(null);

      // Ask user where to save
      const savePath = await save({
        filters: [{ name: 'GLB Model', extensions: ['glb'] }],
        defaultPath: 'character.glb',
      });
      if (!savePath) {
        setIsExporting(false);
        return;
      }

      // Run export
      const glbBuffer = await exportCharacterGlb({
        modelPath: rawModelPath,
        slotAssignments: store.slotAssignments,
        boneMapping: store.boneMapping?.mappings ?? null,
        rootBoneName: store.modelSkeleton?.root ?? null,
        onProgress: (msg) => setStatusMessage(msg),
      });

      // Write to disk
      setStatusMessage('Writing file...');
      await writeFile(savePath, new Uint8Array(glbBuffer));

      setStatusMessage(`Exported to ${savePath}`);
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err) {
      console.error('Export failed:', err);
      setError(`Export failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      setIsExporting(false);
    }
  };

  let tooltip = '';
  if (!store.modelPath) {
    tooltip = 'Load a model first';
  } else if (missingRequired.length > 0) {
    tooltip = `Missing required: ${missingRequired.map((s) => SLOT_LABELS[s]).join(', ')}`;
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <button
        onClick={handleExport}
        disabled={!canExport || isExporting}
        title={tooltip}
        style={{
          padding: '6px 14px',
          background: canExport ? '#1a6a3a' : '#333',
          color: canExport ? '#fff' : '#888',
          border: '1px solid ' + (canExport ? '#2a8a4a' : '#555'),
          borderRadius: '4px',
          cursor: canExport && !isExporting ? 'pointer' : 'not-allowed',
          fontSize: '13px',
          fontWeight: 600,
          opacity: isExporting ? 0.6 : 1,
        }}
      >
        {isExporting ? 'Exporting...' : 'Export GLB'}
      </button>
      {statusMessage && (
        <span style={{ color: '#6ea8d8', fontSize: '12px' }}>
          {statusMessage}
        </span>
      )}
      {error && (
        <span style={{ color: '#e74c3c', fontSize: '12px' }}>
          {error}
        </span>
      )}
    </div>
  );
}
