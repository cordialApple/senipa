const PATHS = {
  portfolio: 'M3 13h4v5H3zM8 8h4v10H8zM13 3h4v15h-4z',
  markets: 'M3 15l4-5 3 3 6-8M12 5h4v4',
  blotter: 'M4 4h12v12H4zM4 8h12M4 12h12M8 8v8',
  risk: 'M10 2.5l6.5 2.5v4.5c0 4-2.7 6.8-6.5 8-3.800-1.200-6.500-4-6.500-8V5z',
  operations: 'M4 6h7M15 6h1M4 14h1M9 14h7M13 4v4M7 12v4',
  search: 'M9 3.500a5.500 5.500 0 1 1 0 11 5.500 5.500 0 0 1 0-11zM13 13l4 4',
  refresh: 'M16 10a6 6 0 1 1-1.800-4.300M16 3v3.500h-3.500',
  download: 'M10 3v9M6.500 8.500L10 12l3.500-3.500M4 16h12',
  close: 'M5 5l10 10M15 5L5 15',
  plus: 'M10 4v12M4 10h12',
  theme: 'M10 3a7 7 0 1 0 0 14zM10 3a7 7 0 0 1 0 14',
  signout: 'M8 4H4v12h4M12 7l3 3-3 3M15 10H8',
  alert: 'M10 3l7.500 13h-15zM10 8v4M10 14v.5',
  check: 'M4 10.500l4 4 8-9',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
