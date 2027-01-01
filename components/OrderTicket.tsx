'use client';

import { type FormEvent, useState } from 'react';
import { api } from '@/lib/client/api';
import { date, money, quantity as formatQuantity } from '@/lib/client/format';
import type { AccountRisk, Market } from '@/lib/client/types';
import { formatCents, formatScaled4, parseCents, parseScaled4, PRICE_ONE } from '@/lib/trading/fixed';
import { evaluateOrder } from '@/lib/trading/risk';
import { maxLoss, type Side } from '@/lib/trading/valuation';
import { Dialog, Meter, Notice } from './ui';

/** Largest quantity both exposure limits allow, in whole contracts. */
function largestOrder(side: Side, price: bigint, room: bigint): bigint {
  const unit = side === 'YES' ? price : PRICE_ONE - price;
  return unit > 0n && room > 0n ? ((room * 100n) / unit) * 10_000n : 0n;
}

/**
 * Runs the server's own pre-trade check in the browser so the trader sees limit
 * usage before submitting. The server still decides, on locked data.
 */
export function OrderTicket({ market, risk, onClose, onFilled }: { market: Market; risk: AccountRisk; onClose: () => void; onFilled: (message: string) => void }) {
  const [side, setSide] = useState<Side>('YES');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const price = parseScaled4(market.price);
  const limits = { base: 0n, market: parseCents(risk.market_limit), gross: parseCents(risk.gross_limit) };
  const inMarket = parseCents(risk.exposure_by_market[market.id] ?? '0');
  const gross = parseCents(risk.gross_exposure);

  let size = 0n;
  let invalid = '';
  try {
    if (input) size = parseScaled4(input);
    if (input && size <= 0n) invalid = 'Quantity must be greater than 0.';
  } catch {
    invalid = 'Enter a number with at most 4 decimal places.';
  }
  const exposure = invalid ? 0n : maxLoss(side, price, size);
  const decision = evaluateOrder({
    halted: risk.status === 'HALTED',
    market: { id: market.id, active: true, expiresAt: new Date(market.expires_at), price },
    order: { side, quantity: size },
    valuation: {
      cash: 0n,
      unrealizedPnl: 0n,
      equity: 0n,
      highWaterMark: 0n,
      drawdown: 0n,
      grossExposure: gross,
      exposureByMarket: new Map([[market.id, inMarket]]),
    },
    limits,
    now: new Date(),
  });
  const room = limits.market - inMarket < limits.gross - gross ? limits.market - inMarket : limits.gross - gross;
  const payout = (size * 100n) / 10_000n;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/orders', { market_id: market.id, side, quantity: input });
      onFilled(`Bought ${formatQuantity(formatScaled4(size))} ${side} at ${market.price}.`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="New Order" onClose={onClose} variant="drawer">
      <form onSubmit={submit} className="ticket">
        <div>
          <h3>{market.title}</h3>
          <p className="muted">{market.description}</p>
          <p className="muted">Expires {date(market.expires_at)}</p>
        </div>

        <fieldset className="segmented">
          <legend>Side</legend>
          {(['YES', 'NO'] as const).map((option) => (
            <label key={option} className={side === option ? `selected ${option}` : ''}>
              <input type="radio" name="side" checked={side === option} onChange={() => setSide(option)} />
              <span>{option}</span>
              <span className="num">{option === 'YES' ? market.price : formatScaled4(PRICE_ONE - price)}</span>
            </label>
          ))}
        </fieldset>

        <label className="field">
          <span className="field-head">
            Quantity
            <button type="button" className="link" onClick={() => setInput(String(largestOrder(side, price, room) / 10_000n))}>Max</button>
          </span>
          <input autoFocus inputMode="decimal" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Contracts" aria-invalid={Boolean(invalid)} />
          {invalid && <span className="negative">{invalid}</span>}
        </label>

        <dl className="facts num">
          <div><dt>Maximum Loss</dt><dd>{money(formatCents(exposure))}</dd></div>
          <div><dt>Maximum Gain</dt><dd>{money(formatCents(payout > exposure ? payout - exposure : 0n))}</dd></div>
        </dl>

        <div className="stack">
          <h4>Post-Trade Exposure</h4>
          <Meter label="Market" value={formatCents(inMarket + exposure)} limit={risk.market_limit} caption={`${money(formatCents(inMarket + exposure))} of ${money(risk.market_limit)}`} />
          <Meter label="Gross" value={formatCents(gross + exposure)} limit={risk.gross_limit} caption={`${money(formatCents(gross + exposure))} of ${money(risk.gross_limit)}`} />
        </div>

        {(size > 0n || risk.status === 'HALTED') && !decision.accepted && <Notice tone="critical">{decision.reason}</Notice>}
        {error && <Notice tone="critical">{error}</Notice>}

        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="button primary" disabled={busy || size <= 0n || Boolean(invalid) || !decision.accepted}>
            {busy ? 'Submitting' : `Buy ${side}`}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
