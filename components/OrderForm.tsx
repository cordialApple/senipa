'use client';

import { type FormEvent, useId, useState } from 'react';
import { money } from '@/lib/client/format';
import { type Cents, formatCents, formatContracts, formatScaled4, parseScaled4, PRICE_ONE, type Scaled4 } from '@/lib/trading/fixed';
import type { Decision } from '@/lib/trading/risk';
import { maxLoss, type Side } from '@/lib/trading/valuation';
import { Meter, Notice } from './ui';

interface Exposure {
  market: Cents;
  gross: Cents;
}

interface Props {
  /** YES-side average price and quantity an order would fill at now. */
  fill: (side: Side, quantity: Scaled4) => { price: Scaled4; filled: Scaled4 };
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
  /** Trade against displayed depth: whole contracts only, with the average price shown. */
  depth?: boolean;
}

const MAX_CONTRACTS = 10_000_000n;

/** Largest whole quantity that fills completely and fits the remaining room. */
function largestOrder(side: Side, fill: Props['fill'], room: Cents): bigint {
  let [low, high] = [0n, MAX_CONTRACTS];
  while (low < high) {
    const size = (low + high + 1n) / 2n;
    const { price, filled } = fill(side, size * PRICE_ONE);
    if (filled === size * PRICE_ONE && maxLoss(side, price, filled) <= room) low = size;
    else high = size - 1n;
  }
  return low;
}

/** Whole cents when the price allows, otherwise four decimals. */
const quote = (price: Scaled4) => formatScaled4(price).replace(/00$/, '');
const sidePrice = (side: Side, yes: Scaled4) => (side === 'YES' ? yes : PRICE_ONE - yes);
const usage = (value: Cents, limit: Cents) => `${money(formatCents(value))} of ${money(formatCents(limit))}`;

export function OrderForm({ fill, exposure, limits, check, onSubmit, onCancel, submitRejected, disabled, halted, depth }: Props) {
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
    else if (depth && quantity % PRICE_ONE !== 0n) invalid = 'Enter a whole number.';
  } catch {
    invalid = 'Enter a number with at most 4 decimal places.';
  }
  const ready = quantity > 0n && !invalid;
  const { price, filled } = fill(side, ready ? quantity : PRICE_ONE);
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
            <span className="num">{quote(sidePrice(option, fill(option, PRICE_ONE).price))}</span>
          </label>
        ))}
      </fieldset>

      <div className="field">
        <span className="field-head">
          <label htmlFor={quantityId}>Quantity</label>
          <button type="button" className="link" onClick={() => setInput(String(largestOrder(side, fill, marketRoom < grossRoom ? marketRoom : grossRoom)))}>Max</button>
        </span>
        <input id={quantityId} inputMode="decimal" value={input} onChange={(e) => { setInput(e.target.value); setError(''); }} placeholder="Contracts" aria-invalid={Boolean(invalid)} />
        {invalid && <span className="negative">{invalid}</span>}
      </div>

      <dl className="facts num">
        {depth && <div><dt>Average Price</dt><dd>{ready ? quote(sidePrice(side, price)) : ''}</dd></div>}
        <div><dt>Maximum Loss</dt><dd>{money(formatCents(loss))}</dd></div>
        <div><dt>Maximum Gain</dt><dd>{money(formatCents(gain > 0n ? gain : 0n))}</dd></div>
      </dl>

      <div className="stack">
        <h4>Post-Trade Exposure</h4>
        <Meter label="Market" value={formatCents(after.market)} limit={formatCents(limits.market)} caption={usage(after.market, limits.market)} />
        <Meter label="Gross" value={formatCents(after.gross)} limit={formatCents(limits.gross)} caption={usage(after.gross, limits.gross)} />
      </div>

      {!decision.accepted && (ready || halted) && <Notice tone="critical">{decision.reason}</Notice>}
      {decision.accepted && ready && filled < quantity && <Notice tone="warning">Partial fill: {formatContracts(filled)} available.</Notice>}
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
