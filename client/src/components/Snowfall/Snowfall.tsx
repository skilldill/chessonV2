import type { CSSProperties } from 'react';

const flakeCount = 40;
const flakes = Array.from({ length: flakeCount }, (_, index) => {
  const sample = (salt: number) => {
    const value = Math.sin((index + 1) * 127.1 + salt * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const crystal = index % 3 === 0;
  const size = crystal ? 7 + sample(1) * 5 : 2 + sample(1) * 2;
  const duration = 15 + sample(2) * 13;

  return {
    crystal,
    style: {
      '--snow-x': `${(index + sample(3)) / flakeCount * 100}%`,
      '--snow-size': `${size}px`,
      '--snow-duration': `${duration}s`,
      '--snow-delay': `${-sample(4) * duration}s`,
      '--snow-drift': `${(sample(5) - 0.5) * 90}px`,
      '--snow-opacity': 0.2 + sample(6) * 0.27,
    } as CSSProperties,
  };
});

export function Snowfall() {
  return (
    <div className="app-snow" aria-hidden="true">
      {flakes.map(({ crystal, style }, index) => (
        <span key={index} className={crystal ? 'app-snow-flake crystal' : 'app-snow-flake'} style={style}>
          {crystal ? '❄︎' : null}
        </span>
      ))}
    </div>
  );
}
