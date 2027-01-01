'use client';

import { useEffect, useRef, useState } from 'react';
import { dateTime, money } from '@/lib/client/format';

export interface BalancePoint {
  at: number;
  balance: number;
}

const HEIGHT = 220;
const MARGIN = { top: 12, right: 16, bottom: 26, left: 68 };

function niceTicks(min: number, max: number): number[] {
  const raw = (max - min) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; t <= max + step * 0.999; t += step) ticks.push(t);
  return ticks;
}

/** Step line of realized balance. Balance only moves when a trade closes, so the line is not interpolated. */
export function BalanceChart({ points }: { points: BalancePoint[] }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const balances = points.map((p) => p.balance);
  const spread = Math.max(...balances) - Math.min(...balances) || Math.max(...balances) * 0.02;
  const ticks = niceTicks(Math.min(...balances) - spread * 0.1, Math.max(...balances) + spread * 0.1);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const [start, end] = [points[0].at, points[points.length - 1].at];

  const x = (at: number) => MARGIN.left + ((at - start) / (end - start || 1)) * (width - MARGIN.left - MARGIN.right);
  const y = (b: number) => MARGIN.top + ((high - b) / (high - low)) * (HEIGHT - MARGIN.top - MARGIN.bottom);
  const path = points.map((p, i) => (i ? `H${x(p.at)}V${y(p.balance)}` : `M${x(p.at)},${y(p.balance)}`)).join('');
  const point = active === null ? null : points[active];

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
      aria-label={`Realized balance, from ${money(balances[0].toFixed(2))} to ${money(balances[balances.length - 1].toFixed(2))}`}
      onPointerMove={(e) => track(e.clientX)}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (step) setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : points.length)) + step)));
      }}
    >
      <svg width={width} height={HEIGHT} aria-hidden>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} />
            <text x={MARGIN.left - 10} y={y(t) + 4} textAnchor="end">{money(t.toFixed(0))}</text>
          </g>
        ))}
        <text x={MARGIN.left} y={HEIGHT - 6}>{dateTime(new Date(start).toISOString())}</text>
        <text x={width - MARGIN.right} y={HEIGHT - 6} textAnchor="end">{dateTime(new Date(end).toISOString())}</text>
        <path className="line" d={path} />
        {point && (
          <>
            <line className="crosshair" x1={x(point.at)} x2={x(point.at)} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} />
            <circle cx={x(point.at)} cy={y(point.balance)} r={5} />
          </>
        )}
      </svg>
      {point && (
        <div className="tooltip" style={{ left: Math.min(width - 150, Math.max(0, x(point.at) - 70)), top: 0 }}>
          <strong className="num">{money(point.balance.toFixed(2))}</strong>
          <span>{dateTime(new Date(point.at).toISOString())}</span>
        </div>
      )}
    </div>
  );
}
