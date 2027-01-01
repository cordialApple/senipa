'use client';

import { api } from '@/lib/client/api';
import { date } from '@/lib/client/format';
import type { AccountRisk, Market } from '@/lib/client/types';
import { formatContracts, formatScaled4, parseCents, parseScaled4 } from '@/lib/trading/fixed';
import { evaluateOrder } from '@/lib/trading/risk';
import { OrderForm } from './OrderForm';
import { Dialog } from './ui';

/** Previews the server's pre-trade check. The server still decides, on locked data. */
export function OrderTicket({ market, risk, onClose, onFilled }: { market: Market; risk: AccountRisk; onClose: () => void; onFilled: (message: string) => void }) {
  const price = parseScaled4(market.price);
  const exposure = { market: parseCents(risk.exposure_by_market[market.id] ?? '0'), gross: parseCents(risk.gross_exposure) };
  const limits = { market: parseCents(risk.market_limit), gross: parseCents(risk.gross_limit) };
  const halted = risk.status === 'HALTED';

  return (
    <Dialog title="New Order" onClose={onClose} variant="drawer">
      <div>
        <h3>{market.title}</h3>
        <p className="muted">{market.description}</p>
        <p className="muted">Expires {date(market.expires_at)}</p>
      </div>
      <OrderForm
        fill={(_, quantity) => ({ price, filled: quantity })}
        exposure={exposure}
        limits={limits}
        halted={halted}
        check={(side, quantity) =>
          evaluateOrder({
            halted,
            market: { id: market.id, active: true, expiresAt: new Date(market.expires_at), price },
            order: { side, quantity },
            valuation: { grossExposure: exposure.gross, exposureByMarket: new Map([[market.id, exposure.market]]) },
            limits,
            now: new Date(),
          })
        }
        onSubmit={async (side, quantity) => {
          const trade = await api<{ entry_price: string }>('/api/orders', { market_id: market.id, side, quantity: formatScaled4(quantity) });
          onFilled(`Bought ${formatContracts(quantity)} ${side}. YES price ${trade.entry_price}.`);
        }}
        onCancel={onClose}
      />
    </Dialog>
  );
}
