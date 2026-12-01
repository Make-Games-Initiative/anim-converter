import { useState } from 'react';
import { useAppStore } from '../store';
import type { CombatAnimSlot, AnimationFileInfo } from '../types';
import { COMBAT_ANIM_SLOTS, REQUIRED_COMBAT_SLOTS, SLOT_LABELS } from '../types';

export default function SlotAssignmentPanel() {
  const store = useAppStore();
  const [pickerSlot, setPickerSlot] = useState<CombatAnimSlot | null>(null);
  const [pickerFilter, setPickerFilter] = useState('');

  const assignedCount = store.slotAssignments.filter((sa) => sa.animationPath !== null).length;
  const requiredMissing = REQUIRED_COMBAT_SLOTS.filter(
    (slot) => !store.slotAssignments.find((sa) => sa.slot === slot)?.animationPath
  );

  const handleAssign = (slot: CombatAnimSlot, file: AnimationFileInfo) => {
    store.assignSlot(slot, file.path, file.name);
    setPickerSlot(null);
    setPickerFilter('');
  };

  const handlePreview = (slot: CombatAnimSlot) => {
    const assignment = store.slotAssignments.find((sa) => sa.slot === slot);
    if (assignment?.animationPath) {
      store.setPreviewingSlot(slot);
      store.setSelectedAnimation(assignment.animationPath);
    }
  };

  // If picker is open, show the picker overlay
  if (pickerSlot !== null) {
    const filtered = store.animationFiles.filter((f) =>
      pickerFilter === '' || f.name.toLowerCase().includes(pickerFilter.toLowerCase())
    );

    return (
      <div style={containerStyle}>
        <div style={headerStyle}>
          <span>Assign: {SLOT_LABELS[pickerSlot]}</span>
          <button onClick={() => { setPickerSlot(null); setPickerFilter(''); }} style={cancelBtnStyle}>
            Cancel
          </button>
        </div>
        <div style={{ padding: '4px 8px', borderBottom: '1px solid #0f3460' }}>
          <input
            type="text"
            placeholder="Filter animations..."
            value={pickerFilter}
            onChange={(e) => setPickerFilter(e.target.value)}
            autoFocus
            style={filterInputStyle}
          />
        </div>
        <div style={{ flex: 1, overflow: 'auto' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '16px', color: '#808080', textAlign: 'center', fontSize: '12px' }}>
              {store.animationFiles.length === 0
                ? 'No animations loaded. Use "Select Animation Folder" first.'
                : 'No animations match the filter.'}
            </div>
          ) : (
            filtered.map((file) => (
              <div
                key={file.path}
                onClick={() => handleAssign(pickerSlot, file)}
                style={pickerItemStyle}
                title={file.relativePath}
              >
                <span style={{ marginRight: '8px', opacity: 0.5, fontSize: '10px' }}>
                  {file.format.toUpperCase()}
                </span>
                {file.name}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      <div style={headerStyle}>
        <span>Combat Animation Slots</span>
        <span style={{ fontSize: '11px', color: '#a0a0a0' }}>
          {assignedCount}/{COMBAT_ANIM_SLOTS.length} assigned
        </span>
      </div>
      {requiredMissing.length > 0 && (
        <div style={warningStyle}>
          Required: {requiredMissing.map((s) => SLOT_LABELS[s]).join(', ')}
        </div>
      )}
      <div style={{ flex: 1, overflow: 'auto' }}>
        {store.slotAssignments.map((sa) => (
          <SlotRow
            key={sa.slot}
            slot={sa.slot}
            animationName={sa.animationName}
            rootMotion={sa.rootMotion}
            isRequired={REQUIRED_COMBAT_SLOTS.includes(sa.slot)}
            isPreviewing={store.previewingSlot === sa.slot}
            onAssign={() => setPickerSlot(sa.slot)}
            onClear={() => store.clearSlot(sa.slot)}
            onPreview={() => handlePreview(sa.slot)}
            onToggleRootMotion={() => store.toggleRootMotion(sa.slot)}
          />
        ))}
      </div>
    </div>
  );
}

interface SlotRowProps {
  slot: CombatAnimSlot;
  animationName: string | null;
  rootMotion: boolean;
  isRequired: boolean;
  isPreviewing: boolean;
  onAssign: () => void;
  onClear: () => void;
  onPreview: () => void;
  onToggleRootMotion: () => void;
}

function SlotRow({ slot, animationName, rootMotion, isRequired, isPreviewing, onAssign, onClear, onPreview, onToggleRootMotion }: SlotRowProps) {
  const assigned = animationName !== null;

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      padding: '6px 10px',
      borderBottom: '1px solid #1a1a3e',
      background: isPreviewing ? 'rgba(30, 80, 60, 0.3)' : 'transparent',
      gap: '6px',
    }}>
      {/* Status indicator */}
      <span style={{
        width: '8px',
        height: '8px',
        borderRadius: '50%',
        background: assigned ? '#4caf50' : (isRequired ? '#ff9800' : '#555'),
        flexShrink: 0,
      }} />

      {/* Slot label */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '12px', color: '#e0e0e0', fontWeight: 500 }}>
          {SLOT_LABELS[slot]}
          {isRequired && !assigned && <span style={{ color: '#ff9800', marginLeft: '4px', fontSize: '10px' }}>*</span>}
        </div>
        <div style={{
          fontSize: '11px',
          color: assigned ? '#80e080' : '#666',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}>
          {animationName ?? '(none)'}
        </div>
      </div>

      {/* Root motion toggle */}
      {assigned && (
        <button
          onClick={onToggleRootMotion}
          style={{
            ...slotBtnStyle,
            color: rootMotion ? '#80c0ff' : '#808080',
            background: rootMotion ? '#0f3460' : '#1a1a2e',
            fontSize: '10px',
            padding: '2px 6px',
          }}
          title={rootMotion ? 'Root motion enabled — click to disable' : 'Root motion disabled — click to enable'}
        >
          {rootMotion ? 'RM' : 'No RM'}
        </button>
      )}

      {/* Actions */}
      <button onClick={onAssign} style={slotBtnStyle} title="Assign animation">
        {assigned ? 'Change' : 'Assign'}
      </button>
      {assigned && (
        <>
          <button onClick={onPreview} style={slotBtnStyle} title="Preview this animation">
            Preview
          </button>
          <button onClick={onClear} style={{ ...slotBtnStyle, color: '#e57373' }} title="Clear assignment">
            X
          </button>
        </>
      )}
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: '#0a0a1a',
  borderRight: '1px solid #0f3460',
  width: '300px',
  flexShrink: 0,
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '8px 12px',
  borderBottom: '1px solid #0f3460',
  fontSize: '12px',
  color: '#a0a0a0',
  flexShrink: 0,
};

const warningStyle: React.CSSProperties = {
  padding: '4px 12px',
  fontSize: '11px',
  color: '#ff9800',
  background: 'rgba(255, 152, 0, 0.08)',
  borderBottom: '1px solid #0f3460',
};

const slotBtnStyle: React.CSSProperties = {
  padding: '2px 8px',
  background: '#0f3460',
  color: '#c0c0c0',
  border: '1px solid #1a4a7a',
  borderRadius: '3px',
  cursor: 'pointer',
  fontSize: '11px',
  flexShrink: 0,
};

const cancelBtnStyle: React.CSSProperties = {
  padding: '2px 10px',
  background: '#4a2020',
  color: '#e0a0a0',
  border: '1px solid #6a3030',
  borderRadius: '3px',
  cursor: 'pointer',
  fontSize: '11px',
};

const filterInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '4px 8px',
  background: '#0d1b3e',
  color: '#e0e0e0',
  border: '1px solid #1a4a7a',
  borderRadius: '3px',
  fontSize: '12px',
  outline: 'none',
};

const pickerItemStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '6px 12px',
  cursor: 'pointer',
  color: '#c0c0c0',
  fontSize: '12px',
  borderBottom: '1px solid #1a1a3e',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};
