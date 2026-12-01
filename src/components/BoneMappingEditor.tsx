import { useState, useMemo, useRef, useEffect } from 'react';
import { useAppStore } from '../store';
import type { BoneMapping } from '../types';

interface Props {
  onClose: () => void;
}

export default function BoneMappingEditor({ onClose }: Props) {
  const store = useAppStore();
  const mapping = store.boneMapping;
  const skeleton = store.modelSkeleton;

  // Local draft of the mappings (source -> target)
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    if (!mapping) return {};
    const m: Record<string, string> = {};
    for (const entry of mapping.entries) {
      m[entry.source] = entry.target;
    }
    return m;
  });

  // Which row is currently picking a target
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  // All target bone names from the model skeleton
  const targetBones = useMemo(() => {
    if (!skeleton) return [];
    return skeleton.bones.map((b) => b.name).sort();
  }, [skeleton]);

  // Which target bones are already assigned
  const usedTargets = useMemo(() => {
    const set = new Set<string>();
    for (const t of Object.values(draft)) {
      if (t) set.add(t);
    }
    return set;
  }, [draft]);

  // Source bones in order from the mapping entries
  const sourceBones = useMemo(() => {
    if (!mapping) return [];
    return mapping.entries.map((e) => e.source);
  }, [mapping]);

  // Filtered target list for the picker
  const filteredTargets = useMemo(() => {
    const lower = search.toLowerCase();
    return targetBones.filter((name) => {
      if (lower && !name.toLowerCase().includes(lower)) return false;
      return true;
    });
  }, [targetBones, search]);

  // Focus search when picker opens
  useEffect(() => {
    if (pickingFor && searchRef.current) {
      searchRef.current.focus();
    }
  }, [pickingFor]);

  if (!mapping || !skeleton) return null;

  const handlePick = (source: string, target: string) => {
    setDraft((prev) => ({ ...prev, [source]: target }));
    setPickingFor(null);
    setSearch('');
  };

  const handleClear = (source: string) => {
    setDraft((prev) => ({ ...prev, [source]: '' }));
    setPickingFor(null);
    setSearch('');
  };

  const handleSave = () => {
    const newMappings: Record<string, string> = {};
    const newEntries = mapping.entries.map((entry) => {
      const target = draft[entry.source] ?? '';
      if (target) newMappings[entry.source] = target;
      return {
        ...entry,
        target,
        confidence: target === entry.target ? entry.confidence : (target ? 1.0 : 0.0),
        matchReasons: target === entry.target ? entry.matchReasons : (target ? ['manual'] : ['cleared']),
      };
    });

    const updated: BoneMapping = {
      ...mapping,
      entries: newEntries,
      mappings: newMappings,
    };
    store.setBoneMapping(updated);
    onClose();
  };

  const changedCount = sourceBones.filter((s) => draft[s] !== (mapping.mappings[s] ?? '')).length;

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={dialogStyle} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={headerStyle}>
          <span style={{ fontSize: '14px', fontWeight: 600 }}>Edit Bone Mapping</span>
          <span style={{ fontSize: '12px', color: '#808080' }}>
            {sourceBones.length} bones
            {changedCount > 0 && <span style={{ color: '#e0e080' }}> ({changedCount} changed)</span>}
          </span>
        </div>

        {/* Column headers */}
        <div style={columnHeaderStyle}>
          <span style={{ flex: 1 }}>Source Bone</span>
          <span style={{ width: '24px' }}></span>
          <span style={{ flex: 1 }}>Target Bone (click to change)</span>
        </div>

        {/* Rows */}
        <div style={listStyle}>
          {sourceBones.map((source) => {
            const target = draft[source] ?? '';
            const original = mapping.mappings[source] ?? '';
            const isChanged = target !== original;
            const isPicking = pickingFor === source;

            return (
              <div key={source}>
                <div style={{
                  ...rowStyle,
                  background: isPicking ? '#1a2a4e' : isChanged ? '#1a3a2a' : undefined,
                }}>
                  {/* Source */}
                  <div style={{ flex: 1, fontSize: '12px', color: '#d0d0d0', fontFamily: 'monospace' }}>
                    {source.split(':').pop()}
                  </div>

                  {/* Arrow */}
                  <span style={{ width: '24px', textAlign: 'center', color: '#505050', fontSize: '12px' }}>→</span>

                  {/* Target (clickable) */}
                  <div
                    style={{
                      flex: 1,
                      fontSize: '12px',
                      fontFamily: 'monospace',
                      padding: '3px 8px',
                      borderRadius: '3px',
                      cursor: 'pointer',
                      border: isPicking ? '1px solid #4080c0' : '1px solid #1a2a4e',
                      background: isPicking ? '#0d1b3e' : '#0a1428',
                      color: target ? (isChanged ? '#80e080' : '#a0c0e0') : '#605050',
                      minHeight: '22px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                    onClick={() => {
                      if (isPicking) {
                        setPickingFor(null);
                        setSearch('');
                      } else {
                        setPickingFor(source);
                        setSearch('');
                      }
                    }}
                  >
                    <span>{target || '(unmapped)'}</span>
                    {target && (
                      <span
                        onClick={(e) => { e.stopPropagation(); handleClear(source); }}
                        style={{ color: '#804040', cursor: 'pointer', marginLeft: '4px', fontSize: '10px' }}
                        title="Clear mapping"
                      >
                        ✕
                      </span>
                    )}
                  </div>
                </div>

                {/* Inline picker dropdown */}
                {isPicking && (
                  <div style={pickerStyle}>
                    <input
                      ref={searchRef}
                      type="text"
                      placeholder="Search target bones..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      style={searchInputStyle}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setPickingFor(null);
                          setSearch('');
                        }
                      }}
                    />
                    <div style={pickerListStyle}>
                      {filteredTargets.map((name) => {
                        const isUsed = usedTargets.has(name) && draft[source] !== name;
                        const isCurrent = draft[source] === name;
                        return (
                          <div
                            key={name}
                            onClick={() => handlePick(source, name)}
                            style={{
                              padding: '3px 8px',
                              fontSize: '12px',
                              fontFamily: 'monospace',
                              cursor: 'pointer',
                              color: isCurrent ? '#80e080' : isUsed ? '#606060' : '#c0c0c0',
                              background: isCurrent ? '#1a3a2a' : undefined,
                            }}
                            onMouseEnter={(e) => {
                              if (!isCurrent) (e.target as HTMLElement).style.background = '#1a2a4e';
                            }}
                            onMouseLeave={(e) => {
                              if (!isCurrent) (e.target as HTMLElement).style.background = '';
                            }}
                          >
                            {name}
                            {isUsed && <span style={{ fontSize: '10px', marginLeft: '6px', color: '#505050' }}>(used)</span>}
                            {isCurrent && <span style={{ fontSize: '10px', marginLeft: '6px' }}>(current)</span>}
                          </div>
                        );
                      })}
                      {filteredTargets.length === 0 && (
                        <div style={{ padding: '8px', fontSize: '12px', color: '#505050', textAlign: 'center' }}>
                          No matching bones
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div style={footerStyle}>
          <button onClick={onClose} style={cancelBtnStyle}>Cancel</button>
          <button onClick={handleSave} style={saveBtnStyle}>
            Apply{changedCount > 0 ? ` (${changedCount} changes)` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.6)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
};

const dialogStyle: React.CSSProperties = {
  background: '#0d1b3e',
  border: '1px solid #0f3460',
  borderRadius: '8px',
  width: '560px',
  maxHeight: '80vh',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '12px 16px',
  borderBottom: '1px solid #0f3460',
  color: '#e0e0e0',
};

const columnHeaderStyle: React.CSSProperties = {
  display: 'flex',
  padding: '6px 16px',
  fontSize: '11px',
  color: '#607090',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
  borderBottom: '1px solid #0a1428',
};

const listStyle: React.CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '4px 0',
};

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '2px 16px',
  gap: '4px',
};

const pickerStyle: React.CSSProperties = {
  margin: '0 16px 4px 16px',
  border: '1px solid #0f3460',
  borderRadius: '4px',
  background: '#0a1428',
  overflow: 'hidden',
};

const searchInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px',
  background: '#060e1e',
  border: 'none',
  borderBottom: '1px solid #0f3460',
  color: '#e0e0e0',
  fontSize: '12px',
  fontFamily: 'monospace',
  outline: 'none',
  boxSizing: 'border-box',
};

const pickerListStyle: React.CSSProperties = {
  maxHeight: '160px',
  overflowY: 'auto',
};

const footerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '8px',
  padding: '12px 16px',
  borderTop: '1px solid #0f3460',
};

const cancelBtnStyle: React.CSSProperties = {
  background: 'none',
  border: '1px solid #0f3460',
  color: '#808080',
  padding: '6px 16px',
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '12px',
};

const saveBtnStyle: React.CSSProperties = {
  background: '#1a4a2a',
  border: '1px solid #2a6a3a',
  color: '#80e080',
  padding: '6px 16px',
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '12px',
};
