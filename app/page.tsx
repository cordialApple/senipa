import Link from 'next/link';

const CONTROLS = [
  ['Pre-Trade Limits', 'Market, gross and drawdown checks on every order.'],
  ['Mark-to-Market', 'Accounts revalued on every price change.'],
  ['Audit Trail', 'Every order decision recorded with its rule.'],
];

export default function Home() {
  return (
    <main className="landing">
      <div className="brand">Senipa</div>
      <h1>Event-Contract Trading and Risk</h1>
      <p>Simulated trading in rates, inflation and labor markets.</p>
      <div className="actions">
        <Link className="button primary" href="/demo">View Demo</Link>
        <Link className="button" href="/login">Sign In</Link>
        <Link className="button" href="/signup">Create Account</Link>
      </div>
      <dl>
        {CONTROLS.map(([term, detail]) => <div key={term}><dt>{term}</dt><dd>{detail}</dd></div>)}
      </dl>
    </main>
  );
}
