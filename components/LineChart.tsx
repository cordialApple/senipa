'use client';

import { useEffect, useRef, useState } from 'react';

export interface ChartPoint {
  at: number;
  value: number;
}

interface Props {
  points: ChartPoint[];
  label: string;
  formatValue: (value: number) => string;
  formatAt: (at: number) => string;
  /** Hold each value until the next point instead of connecting them. */
  step?: boolean;
  /** Fixed value range. Defaults to the range of the data. */
  range?: [number, number];
  /** End of the time axis. Defaults to the last point. */
  until?: number;
  /** Horizontal line with a label, such as an entry price. */
  reference?: { value: number; label: string };
}

const HEIGHT = 220;
const MARGIN = { top: 12, right: 16, bottom: 26, left: 68 };

function niceTicks(min: number, max: number): number[] {
  const raw = (max - min) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const size = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let t = Math.floor(min / size) * size; t <= max + size * 0.999; t += size) ticks.push(t);
  return ticks;
}

function ticksFor(values: number[], range?: [number, number]): number[] {
  if (range) return [0, 1, 2, 3, 4].map((i) => range[0] + ((range[1] - range[0]) * i) / 4);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const pad = (max - min || max * 0.02) * 0.1;
  return niceTicks(min - pad, max + pad);
}

export function LineChart({ points, label, formatValue, formatAt, step, range, until, reference }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const values = points.map((p) => p.value);
  const ticks = ticksFor(values, range);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const last = points[points.length - 1];
  const [start, end] = [points[0].at, until ?? last.at];

  const x = (at: number) => MARGIN.left + ((at - start) / (end - start || 1)) * (width - MARGIN.left - MARGIN.right);
  const y = (value: number) => MARGIN.top + ((high - value) / (high - low)) * (HEIGHT - MARGIN.top - MARGIN.bottom);
  const path = points
    .map((p, i) => (i === 0 ? `M${x(p.at)},${y(p.value)}` : step ? `H${x(p.at)}V${y(p.value)}` : `L${x(p.at)},${y(p.value)}`))
    .join('');
  const point = active === null ? null : points[Math.min(active, points.length - 1)];

  function track(clientX: number) {
    const at = clientX - frame.current!.getBoundingClientRect().left;
    setActive(points.reduce((best, p, i) => (Math.abs(x(p.at) - at) < Math.abs(x(points[best].at) - at) ? i : best), 0));
  }

  return (
    <div
      ref={frame}
      className="chart"
      tabIndex={0}
      role="img"
      aria-label={`${label}, from ${formatValue(values[0])} to ${formatValue(last.value)}`}
      onPointerMove={(e) => track(e.clientX)}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        const move = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (move) setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? (move > 0 ? -1 : points.length)) + move)));
      }}
    >
      <svg width={width} height={HEIGHT} aria-hidden>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} />
            <text x={MARGIN.left - 10} y={y(t) + 4} textAnchor="end">{formatValue(t)}</text>
          </g>
        ))}
        <text x={MARGIN.left} y={HEIGHT - 6}>{formatAt(start)}</text>
        <text x={width - MARGIN.right} y={HEIGHT - 6} textAnchor="end">{formatAt(end)}</text>
        {reference && (
          <>
            <line className="reference" x1={MARGIN.left} x2={width - MARGIN.right} y1={y(reference.value)} y2={y(reference.value)} />
            <text x={width - MARGIN.right} y={y(reference.value) - 6} textAnchor="end">{reference.label}</text>
          </>
        )}
        <path className="line" d={path} />
        {until !== undefined && <circle cx={x(last.at)} cy={y(last.value)} r={4} />}
        {point && (
          <>
            <line className="crosshair" x1={x(point.at)} x2={x(point.at)} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} />
            <circle cx={x(point.at)} cy={y(point.value)} r={5} />
          </>
        )}
      </svg>
      {point && (
        <div className="tooltip" style={{ left: Math.min(width - 150, Math.max(0, x(point.at) - 70)), top: 0 }}>
          <strong className="num">{formatValue(point.value)}</strong>
          <span>{formatAt(point.at)}</span>
        </div>
      )}
    </div>
  );
}
