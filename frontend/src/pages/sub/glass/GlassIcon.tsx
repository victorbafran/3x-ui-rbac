const PATHS = {
  moon: 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  globe:
    'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9',
  down: 'M12 3v13m-5-5 5 5 5-5M4 17v2q0 2 2 2h12q2 0 2-2v-2',
  up: 'M12 16V3M7 8l5-5 5 5M4 17v2q0 2 2 2h12q2 0 2-2v-2',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  wifi: 'M2 8q10-9 20 0M5 12q7-6 14 0M9 16q3-3 6 0M12 20h.01',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4M14 20v1M21 14h.1',
  eye: 'M2 12Q12-4 22 12 12 28 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  hide: 'M3 3l18 18M3 10l-1 2q6 9 14 6M8 6q8-3 14 6l-3 4',
  renew: 'M20 10a8 8 0 1 0-2 8M20 4v6h-6',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M6 18 18 6',
  key: 'M14 13a6 6 0 1 0-3-3L3 18v3h4v-3h3zM17 7h.1',
  link: 'M9 15l6-6M7 11 5 13a4 4 0 0 0 6 6l2-2M11 7l2-2a4 4 0 0 1 6 6l-2 2',
  phone: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M11 18h2',
  guide: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9 9q0-3 3-3c4 0 4 5 0 6v2M12 17h.1',
  bell: 'M5 10a7 7 0 0 1 14 0l2 7H3zM10 20q2 2 4 0',
  support: 'M3 14v-3a9 9 0 0 1 18 0v5q0 5-8 5M3 12h4v6H5q-2 0-2-2zM21 12h-4v6h3',
  send: 'M2 11 22 3l-5 18-6-5-3 3v-5l9-7-7 8z',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
} as const;

export type GlassIconName = keyof typeof PATHS;

export default function GlassIcon({ name }: { name: GlassIconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
