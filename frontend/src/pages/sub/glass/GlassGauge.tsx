import { useId } from 'react';

const CX = 180;
const CY = 125;
const R = 109;
const LENGTH = 2 * Math.PI * R;
const STOPS = ['#54dbff', 'var(--accent)', 'var(--accent)', '#fa84c5'];

interface GlassGaugeProps {
  caption: string;
  value: string;
  unit: string;
  // How much is left, 0 to 1. Unlimited draws a full ring with the infinity badge on it.
  ratio: number;
  unlimited: boolean;
  stopped: boolean;
}

export default function GlassGauge({
  caption,
  value,
  unit,
  ratio,
  unlimited,
  stopped,
}: GlassGaugeProps) {
  const flow = `glass-flow-${useId().replace(/\W/g, '')}`;
  const angle = ratio * 2 * Math.PI;
  const ring = { cx: CX, cy: CY, r: R, strokeWidth: 10, transform: `rotate(-90 ${CX} ${CY})` };
  return (
    <div className={stopped ? 'scene is-off' : 'scene'}>
      <div className="planet">
        <span>{caption}</span>
        <b className={unlimited || value.length > 5 ? 'number long' : 'number'}>{value}</b>
        {unit && <span>{unit}</span>}
      </div>
      <svg className="gauge" viewBox="22 -2 316 254" aria-hidden="true">
        <defs>
          <linearGradient id={flow} x1="0%" x2="90%" y1="0%" y2="80%">
            {STOPS.map((color, i) => (
              <stop key={i} offset={i / (STOPS.length - 1)} stopColor={color} />
            ))}
          </linearGradient>
        </defs>
        <circle {...ring} stroke="var(--track)" />
        <circle
          {...ring}
          r={120}
          strokeWidth={2}
          stroke="var(--sub)"
          strokeDasharray="0.2 7.34"
          opacity={0.42}
        />
        {!stopped && ratio > 0 && (
          <circle
            {...ring}
            stroke={`url(#${flow})`}
            strokeDasharray={`${ratio * LENGTH} ${LENGTH}`}
          />
        )}
        {!stopped && ratio > 0 && !unlimited && (
          <circle
            cx={CX + R * Math.sin(angle)}
            cy={CY - R * Math.cos(angle)}
            r={6}
            fill="var(--accent)"
            stroke="white"
            strokeWidth={3}
          />
        )}
        {!stopped && unlimited && (
          <g className="infinity" transform={`translate(${CX} 17)`}>
            <rect
              x={-23}
              y={-15}
              width={46}
              height={30}
              rx={15}
              fill={`url(#${flow})`}
              stroke="white"
              strokeWidth={3}
            />
            <path
              d="M0 0C-3-5-5-6.5-8-6.5a6.5 6.5 0 0 0 0 13C-5 6.5-3 5 0 0S5-6.5 8-6.5a6.5 6.5 0 0 1 0 13C5 6.5 3 5 0 0Z"
              stroke="var(--button-ink)"
              strokeWidth={3.2}
              strokeLinejoin="round"
            />
          </g>
        )}
      </svg>
    </div>
  );
}
