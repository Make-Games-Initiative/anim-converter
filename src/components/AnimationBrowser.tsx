import { useRef, useEffect, useCallback } from 'react';
import { useAppStore } from '../store';
import type { AnimationFileInfo } from '../types';

const ITEM_HEIGHT = 28;

export default function AnimationBrowser() {
  const store = useAppStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollTopRef = useRef(0);
  const forceUpdateRef = useRef(0);

  // Force re-render on scroll for virtualization
  const handleScroll = useCallback(() => {
    if (containerRef.current) {
      scrollTopRef.current = containerRef.current.scrollTop;
      forceUpdateRef.current++;
      // Trigger re-render
      containerRef.current.dispatchEvent(new Event('virtualscroll'));
    }
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.addEventListener('scroll', handleScroll);
    return () => container.removeEventListener('scroll', handleScroll);
  }, [handleScroll]);

  const files = store.animationFiles;

  if (files.length === 0) {
    return (
      <div style={containerStyle}>
        <div style={{ padding: '16px', color: '#808080', textAlign: 'center', fontSize: '13px' }}>
          No animations loaded.
          <br />
          Use "Select Animation Folder" to scan for animation files.
        </div>
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      <div style={{
        padding: '8px 12px',
        borderBottom: '1px solid #0f3460',
        fontSize: '12px',
        color: '#a0a0a0',
        flexShrink: 0,
      }}>
        Animations ({files.length})
      </div>
      <VirtualList
        items={files}
        selectedPath={store.selectedAnimation}
        onSelect={(path) => store.setSelectedAnimation(path)}
        containerRef={containerRef}
      />
    </div>
  );
}

interface VirtualListProps {
  items: AnimationFileInfo[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
  containerRef: React.RefObject<HTMLDivElement>;
}

function VirtualList({ items, selectedPath, onSelect, containerRef }: VirtualListProps) {
  const scrollTop = containerRef.current?.scrollTop ?? 0;
  const containerHeight = containerRef.current?.clientHeight ?? 600;

  const totalHeight = items.length * ITEM_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - 5);
  const endIndex = Math.min(
    items.length,
    Math.ceil((scrollTop + containerHeight) / ITEM_HEIGHT) + 5
  );

  const visibleItems = items.slice(startIndex, endIndex);

  return (
    <div
      ref={containerRef}
      style={{
        flex: 1,
        overflow: 'auto',
        position: 'relative',
      }}
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        {visibleItems.map((file, i) => {
          const index = startIndex + i;
          const isSelected = file.path === selectedPath;
          return (
            <div
              key={file.path}
              onClick={() => onSelect(file.path)}
              style={{
                position: 'absolute',
                top: index * ITEM_HEIGHT,
                left: 0,
                right: 0,
                height: ITEM_HEIGHT,
                display: 'flex',
                alignItems: 'center',
                padding: '0 12px',
                cursor: 'pointer',
                background: isSelected ? '#0f3460' : 'transparent',
                color: isSelected ? '#fff' : '#c0c0c0',
                fontSize: '12px',
                borderBottom: '1px solid #1a1a3e',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={file.relativePath}
            >
              <span style={{ marginRight: '8px', opacity: 0.5 }}>
                {file.format.toUpperCase()}
              </span>
              {file.name}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: '#0a0a1a',
  borderRight: '1px solid #0f3460',
  width: '280px',
  flexShrink: 0,
};
