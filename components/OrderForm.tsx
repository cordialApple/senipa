'use client';

import { type FormEvent, useId, useState } from 'react';
import { money } from '@/lib/client/format';
import { type Cents, formatCents, formatScaled4, parseScaled4, PRICE_ONE, type Scaled4 } from '@/lib/trading/fixed';
import type { Decision } from '@/lib/trading/risk';
import { maxLoss, type Side } from '@/lib/trading/valuation';
import { Meter, Notice } from './ui';

interface Exposure {
  market: Cents;
  gross: Cents;
}

interface Props {
  price: Scaled4;
  exposure: Exposure;
  limits: Exposure;
  /** The pre-trade check, run on every change to preview the decision. */
  check: (side: Side, quantity: Scaled4) => Decision;
  onSubmit: (side: Side, quantity: Scaled4) => Promise<void> | void;
  onCancel?: () => void;
  /** Submit orders that fail the check, so the rejection is recorded. */
  submitRejected?: boolean;
  disabled?: boolean;
  halted?: boolean;
}

/** Largest whole quantity that fits the remaining room. */
function largestOrder(side: Side, price: Scaled4, room: Cents): bigint {
  const unit = side === 'YES' ? price : PRICE_ONE - price;
  return unit > 0n && room > 0n ? (room * 100n) / unit : 0n;
}

/** Whole cents when the price allows, otherwise four decimals. */
const quote = (price: Scaled4) => formatScaled4(price).replace(/00$/, '');
const usage = (value: Cents, limit: Cents) => `${money(formatCents(value))} of ${money(formatCents(limit))}`;

export function OrderForm({ price, exposure, limits, check, onSubmit, onCancel, submitRejected, disabled, halted }: Props) {
  const [side, setSide] = useState<Side>('YES');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const quantityId = useId();

  let quantity = 0n;
  let invalid = '';
  try {
    if (input) quantity = parseScaled4(input);
    if (input && quantity <= 0n) invalid = 'Quantity must be greater than 0.';
  } catch {
    invalid = 'Enter a number with at most 4 decimal places.';
  }
  const ready = quantity > 0n && !invalid;
  const loss = ready ? maxLoss(side, price, quantity) : 0n;
  const gain = ready ? quantity / 100n - loss : 0n;
  const after = { market: exposure.market + loss, gross: exposure.gross + loss };
  const decision = check(side, ready ? quantity : 1n);
  const marketRoom = limits.market - exposure.market;
  const grossRoom = limits.gross - exposure.gross;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onSubmit(side, quantity);
      setInput('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="ticket">
      <fieldset className="segmented">
        <legend>Side</legend>
        {(['YES', 'NO'] as const).map((option) => (
          <label key={option} className={side === option ? 'selected' : ''}>
            <input type="radio" name="side" checked={side === option} onChange={() => setSide(option)} />
            <span>{option}</span>
            <span className="num">{quote(option === 'YES' ? price : PRICE_ONE - price)}</span>
          </label>
        ))}
      </fieldset>

      <div className="field">
        <span className="field-head">
          <label htmlFor={quantityId}>Quantity</label>
          <button type="button" className="link" onClick={() => setInput(String(largestOrder(side, price, marketRoom < grossRoom ? marketRoom : grossRoom)))}>Max</button>
        </span>
        <input id={quantityId} inputMode="decimal" value={input} onChange={(e) => { setInput(e.target.value); setError(''); }} placeholder="Contracts" aria-invalid={Boolean(invalid)} />
        {invalid && <span className="negative">{invalid}</span>}
      </div>

      <dl className="facts num">
        <div><dt>Maximum Loss</dt><dd>{money(formatCents(loss))}</dd></div>
        <div><dt>Maximum Gain</dt><dd>{money(formatCents(gain > 0n ? gain : 0n))}</dd></div>
      </dl>

      <div className="stack">
        <h4>Post-Trade Exposure</h4>
        <Meter label="Market" value={formatCents(after.market)} limit={formatCents(limits.market)} caption={usage(after.market, limits.market)} />
        <Meter label="Gross" value={formatCents(after.gross)} limit={formatCents(limits.gross)} caption={usage(after.gross, limits.gross)} />
      </div>

      {!decision.accepted && (ready || halted) && <Notice tone="critical">{decision.reason}</Notice>}
      {error && <Notice tone="critical">{error}</Notice>}

      <div className="dialog-actions">
        {onCancel && <button type="button" className="button" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="button primary" disabled={disabled || busy || !ready || (!decision.accepted && !submitRejected)}>
          {busy ? 'Submitting' : `Buy ${side}`}
        </button>
      </div>
    </form>
  );
}
