import { useAppStore } from '../store';

export default function AnimationControls() {
  const store = useAppStore();

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: '12px',
      padding: '8px 16px',
      background: '#16213e',
      borderTop: '1px solid #0f3460',
      height: '44px',
      flexShrink: 0,
    }}>
      <button
        onClick={() => store.setIsPlaying(!store.isPlaying)}
        style={{
          ...buttonStyle,
          width: '60px',
        }}
      >
        {store.isPlaying ? 'Pause' : 'Play'}
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <label style={{ color: '#a0a0a0', fontSize: '12px' }}>Speed:</label>
        <select
          value={store.playbackSpeed}
          onChange={(e) => store.setPlaybackSpeed(Number(e.target.value))}
          style={selectStyle}
        >
          <option value={0.25}>0.25x</option>
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={1.5}>1.5x</option>
          <option value={2}>2x</option>
        </select>
      </div>

      {store.selectedAnimation && (
        <span style={{ color: '#808080', fontSize: '12px', marginLeft: 'auto' }}>
          {store.selectedAnimation.split('/').pop()?.split('\\').pop()}
        </span>
      )}
    </div>
  );
}

const buttonStyle: React.CSSProperties = {
  padding: '4px 10px',
  background: '#0f3460',
  color: '#e0e0e0',
  border: '1px solid #1a4a7a',
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '13px',
};

const selectStyle: React.CSSProperties = {
  padding: '3px 6px',
  background: '#0f3460',
  color: '#e0e0e0',
  border: '1px solid #1a4a7a',
  borderRadius: '4px',
  fontSize: '12px',
};
