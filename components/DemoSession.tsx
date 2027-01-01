'use client';

import Link from 'next/link';
import { useEffect, useReducer, useState } from 'react';
import { label, money, signedMoney, toneOf } from '@/lib/client/format';
import {
  checkOrder,
  type DemoEvent,
  type DemoMarket,
  type DemoPosition,
  demoReducer,
  type DemoState,
  DRAWDOWN_LIMIT,
  exitPrice,
  limitsOf,
  previewFill,
  type Result,
  startSession,
  STARTING_CASH,
  TARGET,
  TICK_MS,
  TOTAL_TICKS,
  valueSession,
} from '@/lib/demo/session';
import { formatCents, formatContracts, formatScaled4, type Scaled4 } from '@/lib/trading/fixed';
import { pnl } from '@/lib/trading/valuation';
import { type Column, DataTable } from './DataTable';
import { OrderBook, TradeTape } from './OrderFlow';
import { LineChart } from './LineChart';
import { OrderForm } from './OrderForm';
import { Badge, Dialog, Meter, Notice, Panel, Stat, type Tone } from './ui';

const clock = (ticks: number): string => {
  const seconds = Math.ceil((ticks * TICK_MS) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
const cents = (price: Scaled4): string => formatScaled4(price).replace(/00$/, '');

const RESULT: Record<Result, { title: string; tone: Tone }> = {
  TARGET_MET: { title: 'Target Met', tone: 'good' },
  TARGET_MISSED: { title: 'Target Missed', tone: 'neutral' },
  HALTED: { title: 'Trading Halted', tone: 'critical' },
};

const EVENT_TONE: Record<DemoEvent['type'], Tone> = {
  ORDER_FILLED: 'good',
  ORDER_REJECTED: 'warning',
  POSITION_CLOSED: 'neutral',
  MARKET_SETTLED: 'info',
  ACCOUNT_HALTED: 'critical',
};

const eventColumns: Column<DemoEvent>[] = [
  { id: 'time', header: 'Time', width: '60px', cell: (e) => <span className="num">{clock(e.tick)}</span> },
  { id: 'event', header: 'Event', width: '150px', cell: (e) => <Badge tone={EVENT_TONE[e.type]}>{label(e.type)}</Badge> },
  { id: 'market', header: 'Market', cell: (e) => e.market },
  { id: 'detail', header: 'Detail', cell: (e) => e.detail },
];

const randomSeed = () => crypto.getRandomValues(new Int32Array(1))[0];

export function DemoSession() {
  const [state, dispatch] = useReducer(demoReducer, 0, startSession);
  const [phase, setPhase] = useState<'ready' | 'running' | 'paused'>('ready');
  const [selected, setSelected] = useState('cpi');
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => {
    if (phase !== 'running' || state.result) return;
    const timer = setInterval(() => dispatch({ type: 'tick' }), TICK_MS);
    return () => clearInterval(timer);
  }, [phase, state.result]);

  // Follow the calendar: when the selected market settles, show the next one.
  const next = state.markets.find((m) => !m.result);
  const settledCount = state.markets.filter((m) => m.result).length;
  useEffect(() => {
    if (settledCount === 0 || settledCount === state.markets.length) return;
    const upcoming = state.markets[settledCount].id;
    setSelected((current) => (state.markets.findIndex((m) => m.id === current) < settledCount ? upcoming : current));
    // Only a settlement should move the selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledCount]);

  function start() {
    const seed = Number(new URLSearchParams(window.location.search).get('seed')) || randomSeed();
    dispatch({ type: 'restart', seed });
    setSelected('cpi');
    setReviewing(false);
    setPhase('running');
  }

  const valuation = valueSession(state);
  const limits = limitsOf(valuation);
  const market = state.markets.find((m) => m.id === selected)!;
  const sessionPnl = valuation.equity - STARTING_CASH;
  const latest = state.events.find((e) => e.type === 'MARKET_SETTLED');
  const announcing = latest && state.tick - latest.tick < 12 ? latest : null;
  const live = phase === 'running' && !state.result;

  const positionColumns: Column<DemoPosition>[] = [
    { id: 'market', header: 'Market', cell: (p) => state.markets.find((m) => m.id === p.marketId)!.title },
    { id: 'side', header: 'Side', cell: (p) => <span className={`side ${p.side}`}>{p.side}</span> },
    { id: 'quantity', header: 'Quantity', numeric: true, cell: (p) => Number(formatContracts(p.quantity)).toLocaleString('en-US') },
    { id: 'entry', header: 'Entry', numeric: true, cell: (p) => cents(p.entryPrice) },
    { id: 'mark', header: 'Mark', numeric: true, cell: (p) => cents(exitPrice(state.markets.find((m) => m.id === p.marketId)!, p.side)) },
    {
      id: 'pnl', header: 'Unrealized P&L', numeric: true,
      cell: (p) => {
        const value = formatCents(pnl(p.side, p.entryPrice, exitPrice(state.markets.find((m) => m.id === p.marketId)!, p.side), p.quantity));
        return <span className={toneOf(value)}>{signedMoney(value)}</span>;
      },
    },
    { id: 'close', header: '', width: '70px', cell: (p) => <button className="button small" disabled={!live} onClick={() => dispatch({ type: 'close', positionId: p.id })}>Close</button> },
  ];

  return (
    <div className="demo">
      <header className="topbar">
        <Link href="/" className="brand">Senipa</Link>
        <span className="environment">Simulated Data</span>
        <span className="spacer" />
        {phase !== 'ready' && (
          <>
            <span className="countdown num" role="timer">
              {state.result ? 'Session Complete' : next ? `${next.name} in ${clock(next.releaseTick - state.tick)}` : ''}
            </span>
            {!state.result && <button className="button" onClick={() => setPhase(phase === 'paused' ? 'running' : 'paused')}>{phase === 'paused' ? 'Resume' : 'Pause'}</button>}
            <button className="button" onClick={start}>Restart</button>
          </>
        )}
      </header>

      <main id="content">
        {state.halted && !state.result && <Notice tone="critical">Trading Halted: Drawdown limit reached. Closing trades only.</Notice>}
        {announcing && (
          <div className="release" role="status" key={announcing.id}>
            <strong>{announcing.market}</strong>
            <span>{announcing.detail}</span>
          </div>
        )}

        <div className="stats">
          <Stat label="Equity" value={money(formatCents(valuation.equity))} detail={`Cash ${money(formatCents(valuation.cash))}`} />
          <Stat label="Session P&L" value={signedMoney(formatCents(sessionPnl))} tone={toneOf(formatCents(sessionPnl))} detail={`Target ${signedMoney(formatCents(TARGET))}`} />
          <div className="stat"><Meter label="Progress to Target" value={formatCents(sessionPnl > 0n ? sessionPnl : 0n)} limit={formatCents(TARGET)} kind="progress" caption={`${money(formatCents(sessionPnl > 0n ? sessionPnl : 0n))} of ${money(formatCents(TARGET))}`} /></div>
          <div className="stat"><Meter label="Drawdown Limit" value={formatCents(valuation.drawdown)} limit={formatCents(DRAWDOWN_LIMIT)} caption={`${money(formatCents(valuation.drawdown))} of ${money(formatCents(DRAWDOWN_LIMIT))}`} /></div>
        </div>

        <div className="desk">
          <div className="column flow">
            <Panel title="Order Book" note="YES" flush><OrderBook book={market.book} /></Panel>
            <Panel title="Trades" flush><TradeTape book={market.book} formatTick={clock} /></Panel>
          </div>
          <div className="column">
            <section className="panel">
              <div className="calendar" role="tablist" aria-label="Release Calendar">
                {state.markets.map((m) => <MarketTab key={m.id} market={m} tick={state.tick} selected={m.id === selected} onSelect={() => setSelected(m.id)} />)}
              </div>
              <div className="panel-body"><MarketChart market={market} position={state.positions.find((p) => p.marketId === market.id)} /></div>
            </section>
            <Panel title="Open Positions" flush>
              <DataTable name="positions" toolbar={false} rows={state.positions} columns={positionColumns} rowKey={(p) => String(p.id)} empty={{ title: 'No Open Positions' }} />
            </Panel>
          </div>
          <Panel title={market.title}>
            {market.result ? (
              <div className="empty">
                <strong>{market.result.print}</strong>
                <p>Settled {market.result.outcome}</p>
              </div>
            ) : (
              <OrderForm
                key={market.id}
                fill={(side, quantity) => previewFill(market, side, quantity)}
                depth
                exposure={{ market: valuation.exposureByMarket.get(market.id) ?? 0n, gross: valuation.grossExposure }}
                limits={limits}
                halted={state.halted}
                disabled={!live}
                submitRejected
                check={(side, quantity) => checkOrder(state, market.id, side, quantity)}
                onSubmit={(side, quantity) => {
                  const { accepted } = checkOrder(state, market.id, side, quantity);
                  dispatch({ type: 'order', marketId: market.id, side, quantity });
                  // Keeps the quantity in the form so it can be reduced.
                  if (!accepted) throw new Error('Order rejected.');
                }}
              />
            )}
          </Panel>
        </div>

        <Panel title="Decision Log" flush>
          <DataTable name="events" toolbar={false} rows={state.events} columns={eventColumns} rowKey={(e) => String(e.id)} empty={{ title: 'No Events' }} />
        </Panel>
      </main>

      {phase === 'ready' && (
        <Dialog title="Trading Session" onClose={start}>
          <p>Three economic releases in {(TOTAL_TICKS * TICK_MS) / 1000} seconds. Each contract settles at $1 or $0.</p>
          <dl className="facts num">
            <div><dt>Capital</dt><dd>{money(formatCents(STARTING_CASH))}</dd></div>
            <div><dt>Profit Target</dt><dd>{money(formatCents(TARGET))}</dd></div>
            <div><dt>Drawdown Limit</dt><dd>{money(formatCents(DRAWDOWN_LIMIT))}</dd></div>
          </dl>
          <div className="dialog-actions"><button className="button primary" autoFocus onClick={start}>Start Session</button></div>
        </Dialog>
      )}
      {state.result && !reviewing && <Scorecard state={state} result={state.result} onReview={() => setReviewing(true)} onRestart={start} />}
    </div>
  );
}

function MarketTab({ market, tick, selected, onSelect }: { market: DemoMarket; tick: number; selected: boolean; onSelect: () => void }) {
  const before = market.history[Math.max(0, market.history.length - 11)];
  const change = Math.round((market.history[market.history.length - 1] - before) * 100);
  return (
    <button role="tab" aria-selected={selected} onClick={onSelect}>
      <span className="calendar-name">{market.title}</span>
      {market.result ? (
        <span className="calendar-price">Settled {market.result.outcome}</span>
      ) : (
        <span className="calendar-price num">
          {cents(market.price)} <small className={change > 0 ? 'positive' : change < 0 ? 'negative' : 'muted'}>{change > 0 ? `+${change}` : change}¢</small>
        </span>
      )}
      <span className="muted num">{market.result ? market.result.print : `Releases in ${clock(market.releaseTick - tick)}`}</span>
    </button>
  );
}

function MarketChart({ market, position }: { market: DemoMarket; position?: DemoPosition }) {
  return (
    <LineChart
      points={market.history.map((value, at) => ({ at: Math.min(at, market.releaseTick), value }))}
      label={`${market.title} price`}
      formatValue={(v) => v.toFixed(2)}
      formatAt={clock}
      range={[0, 1]}
      until={market.releaseTick}
      reference={position && { value: Number(position.entryPrice) / 10_000, label: `Entry ${cents(position.entryPrice)}` }}
    />
  );
}

function Scorecard({ state, result, onReview, onRestart }: { state: DemoState; result: Result; onReview: () => void; onRestart: () => void }) {
  const earned = formatCents(state.cash - STARTING_CASH);
  const rows: Array<[string, string, string?]> = [
    ['Session P&L', signedMoney(earned), toneOf(earned)],
    ['Return', `${(Number(state.cash - STARTING_CASH) / Number(STARTING_CASH) * 100).toFixed(2)}%`],
    ['Worst Drawdown', money(formatCents(state.worstDrawdown))],
    ['Peak Gross Limit Usage', `${(Number(state.peakUsageBps) / 100).toFixed(0)}%`],
    ['Orders Filled', String(state.orders)],
    ['Orders Rejected', String(state.rejections)],
  ];
  return (
    <Dialog title="Session Summary" onClose={onReview}>
      <div><Badge tone={RESULT[result].tone}>{RESULT[result].title}</Badge></div>
      <dl className="facts num">
        {rows.map(([term, value, tone]) => <div key={term}><dt>{term}</dt><dd className={tone}>{value}</dd></div>)}
      </dl>
      <div className="dialog-actions">
        <button className="button" onClick={onReview}>Review Session</button>
        <button className="button primary" autoFocus onClick={onRestart}>New Session</button>
      </div>
    </Dialog>
  );
}
