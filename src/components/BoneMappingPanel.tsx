import { useState } from 'react';
import { useAppStore } from '../store';
import BoneMappingEditor from './BoneMappingEditor';

export default function BoneMappingPanel() {
  const store = useAppStore();
  const mapping = store.boneMapping;
  const [expanded, setExpanded] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  if (!mapping) {
    return (
      <div style={containerStyle}>
        <span style={{ color: '#808080', fontSize: '12px' }}>
          Bone mapping will appear after loading a model and selecting an animation.
        </span>
      </div>
    );
  }

  const mapped = mapping.entries.filter((e) => e.target !== '');
  const unmapped = mapping.entries.filter((e) => e.target === '');
  const COLLAPSED_COUNT = 8;
  const visibleMapped = expanded ? mapped : mapped.slice(0, COLLAPSED_COUNT);
  const hasMore = mapped.length > COLLAPSED_COUNT;

  return (
    <>
      <div style={{ ...containerStyle, flexDirection: expanded ? 'column' : 'row', alignItems: expanded ? 'stretch' : 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: expanded ? '6px' : 0 }}>
          <span style={{ color: '#a0a0a0', fontSize: '12px', whiteSpace: 'nowrap' }}>
            Bone Mapping: {mapped.length} mapped, {unmapped.length} unmapped
          </span>
          <button
            onClick={() => setEditorOpen(true)}
            style={editBtnStyle}
          >
            Edit
          </button>
          {hasMore && (
            <button
              onClick={() => setExpanded(!expanded)}
              style={toggleBtnStyle}
            >
              {expanded ? 'Collapse' : `Show all ${mapped.length}`}
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', flex: 1, maxHeight: expanded ? '200px' : 'none', overflowY: expanded ? 'auto' : 'visible' }}>
          {visibleMapped.map((entry) => (
            <span
              key={entry.source}
              style={{
                fontSize: '11px',
                padding: '2px 6px',
                borderRadius: '3px',
                background: entry.confidence > 0.8 ? '#1a4a2a' : entry.confidence > 0.5 ? '#4a4a1a' : '#4a1a1a',
                color: entry.confidence > 0.8 ? '#80e080' : entry.confidence > 0.5 ? '#e0e080' : '#e08080',
              }}
            >
              {entry.source.split(':').pop()} → {entry.target}
            </span>
          ))}
          {!expanded && hasMore && (
            <span
              onClick={() => setExpanded(true)}
              style={{ color: '#6090c0', fontSize: '11px', alignSelf: 'center', cursor: 'pointer' }}
            >
              +{mapped.length - COLLAPSED_COUNT} more
            </span>
          )}
        </div>
        {expanded && unmapped.length > 0 && (
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px', borderTop: '1px solid #0f3460', paddingTop: '4px' }}>
            <span style={{ color: '#808080', fontSize: '11px', marginRight: '4px' }}>Unmapped:</span>
            {unmapped.map((entry) => (
              <span
                key={entry.source}
                style={{
                  fontSize: '11px',
                  padding: '2px 6px',
                  borderRadius: '3px',
                  background: '#2a1a1a',
                  color: '#a06060',
                }}
              >
                {entry.source.split(':').pop()}
              </span>
            ))}
          </div>
        )}
      </div>
      {editorOpen && <BoneMappingEditor onClose={() => setEditorOpen(false)} />}
    </>
  );
}

const containerStyle: React.CSSProperties = {
  display: 'flex',
  padding: '6px 16px',
  background: '#0d1b3e',
  borderTop: '1px solid #0f3460',
  minHeight: '32px',
  flexShrink: 0,
};

const editBtnStyle: React.CSSProperties = {
  background: '#0f3460',
  border: '1px solid #1a4a80',
  color: '#a0c0e0',
  fontSize: '11px',
  padding: '1px 10px',
  borderRadius: '3px',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const toggleBtnStyle: React.CSSProperties = {
  background: 'none',
  border: '1px solid #0f3460',
  color: '#6090c0',
  fontSize: '11px',
  padding: '1px 8px',
  borderRadius: '3px',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};
