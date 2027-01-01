import { type Book, buyShare, type Level } from '@/lib/demo/book';
import { Empty } from './ui';

const LEVELS = 5;
const price = (cents: number) => (cents / 100).toFixed(2);
const size = (contracts: number) => contracts.toLocaleString('en-US');

function Side({ levels, side, largest }: { levels: Level[]; side: 'bid' | 'ask'; largest: number }) {
  return levels.map((level) => (
    <tr key={level.price} className={side}>
      <td className="num">{price(level.price)}</td>
      <td className="right num">
        <span className="depth" style={{ width: `${(level.size / largest) * 100}%` }} />
        <span className="depth-size">{size(level.size)}</span>
      </td>
    </tr>
  ));
}

/** Resting quotes on the YES side. Asks above, bids below, best prices next to the spread. */
export function OrderBook({ book }: { book: Book }) {
  const asks = book.asks.slice(0, LEVELS);
  const bids = book.bids.slice(0, LEVELS);
  if (!asks.length && !bids.length) return <Empty title="Closed" />;
  const largest = Math.max(...[...asks, ...bids].map((l) => l.size));
  const spread = asks.length && bids.length ? price(asks[0].price - bids[0].price) : 'None';
  return (
    <table className="book">
      <thead><tr><th>Price</th><th className="right">Size</th></tr></thead>
      <tbody><Side levels={[...asks].reverse()} side="ask" largest={largest} /></tbody>
      <tbody><tr className="spread"><td>Spread</td><td className="right num">{spread}</td></tr></tbody>
      <tbody><Side levels={bids} side="bid" largest={largest} /></tbody>
    </table>
  );
}

/** Latest trades, newest first, with the share of their volume that bought. */
export function TradeTape({ book, formatTick }: { book: Book; formatTick: (tick: number) => string }) {
  const share = buyShare(book.prints);
  if (share === null) return <Empty title="No Trades" />;
  const buying = Math.round(share * 100);
  return (
    <>
      <div className="imbalance num">
        <div className="imbalance-head"><span>Buy {buying}%</span><span>Sell {100 - buying}%</span></div>
        <div className="imbalance-track"><span style={{ width: `${buying}%` }} /></div>
      </div>
      <table className="tape">
        <thead><tr><th>Time</th><th>Trade</th><th className="right">Price</th><th className="right">Size</th></tr></thead>
        <tbody>
          {book.prints.slice(0, 9).map((p) => (
            <tr key={p.id} className={p.own ? 'own' : undefined}>
              <td className="num">{formatTick(p.tick)}</td>
              <td className={p.taker === 'BUY' ? 'positive' : 'negative'}>{p.taker === 'BUY' ? 'Buy' : 'Sell'}</td>
              <td className="right num">{price(p.price)}</td>
              <td className="right num">{size(p.size)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
