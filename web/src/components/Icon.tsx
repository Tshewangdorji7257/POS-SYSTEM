// One of only two files allowed to use dangerouslySetInnerHTML (CLAUDE.md rule 6).
// SVG path table ported verbatim from script.js:237-278 and js/ui.js:4-7.

const ICONS: Record<string, string> = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  pos: '<path d="M4 10h16l-1.2-5.2A1 1 0 0 0 17.8 4H6.2a1 1 0 0 0-1 .8L4 10Z"/><path d="M5 10v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9"/><path d="M9 14h6"/>',
  orders: '<path d="M4 11h16a8 8 0 0 1-16 0Z"/><path d="M8 7c0-1.5 1.5-1.5 1.5-3M12.500 7c0-1.500 1.500-1.500 1.500-3"/><path d="M8 20h8"/>',
  menu: '<path d="M7 3v7a2 2 0 0 1-4 0V3M5 12v9M17 3c-2 1-3 3.500-3 6.500 0 2 1 3.500 3 3.500V3ZM17 13v8"/>',
  products: '<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9L12 3Z"/><path d="m4 7.500 8 4.500 8-4.500M12 12v9"/>',
  purchases: '<circle cx="9" cy="20" r="1.300"/><circle cx="18" cy="20" r="1.300"/><path d="M2.500 3.500h3l2.300 11.200a1 1 0 0 0 1 .8h9.100a1 1 0 0 0 1-.8L20.500 8H6.500"/>',
  inventory: '<path d="M3 9.500 12 4l9 5.500V20H3V9.500Z"/><path d="M7 20v-7h10v7M7 16.500h10"/>',
  invoices: '<path d="M6 3h12v18l-2.500-1.700L13 21l-2.500-1.700L8 21l-2-1.700V3Z"/><path d="M9.500 8h5M9.500 12h5"/>',
  payments: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
  customers: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.200a6.500 6.500 0 0 1 3.500 5.800"/>',
  suppliers: '<path d="M2.500 6h11v11h-11zM13.500 10h4l3.500 3.500V17h-7.500z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  expenses: '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Zm0 0a2 2 0 0 1 2-2h10v2"/><path d="M15.500 13.500h.01"/>',
  gst: '<path d="M19 5 5 19"/><circle cx="7.500" cy="7.500" r="2.500"/><circle cx="16.500" cy="16.500" r="2.500"/>',
  reports: '<path d="M4 4v16h16"/><path d="M8.500 16v-4M13 16V8M17.500 16v-6"/>',
  users: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.500"/><path d="M8 17a4 4 0 0 1 8 0"/>',
  branches: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z"/><path d="M10 20v-5h4v5"/>',
  audit: '<path d="M3.500 12a8.500 8.500 0 1 0 2.800-6.300L3.500 8M3.500 4v4h4M12 8v4.500l3 1.800"/>',
  subscription: '<path d="M12 3.500 14.600 9l6 .7-4.400 4.100 1.200 5.900L12 16.800l-5.400 2.900 1.200-5.900L3.400 9.700l6-.7L12 3.500Z"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.500 7l.8 13h9.400l.8-13M10 11v5M14 11v5"/>',
  edit: '<path d="M4 20h4L19.500 8.500l-4-4L4 16v4ZM13 7l4 4"/>',
  restore: '<path d="M4 9h10a6 6 0 0 1 0 12H9M4 9l4-4M4 9l4 4"/>',
  bell: '<path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.500 2 6.500H4S6 15 6 10ZM10 20a2 2 0 0 0 4 0"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>', logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.500-8.500M16 7l3 3"/>',
  grid: '<rect x="4" y="4" width="6.500" height="6.500" rx="1"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01"/>',
  alert: '<path d="M12 4 2.800 20h18.400L12 4ZM12 10v4.500M12 17.300h.01"/>',
  cash: '<rect x="2.500" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6 12h.01M18 12h.01"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17.500h2"/>',
  bank: '<path d="M3 9.500 12 4l9 5.500H3ZM5.500 10v7M10 10v7M14 10v7M18.500 10v7M3 20h18"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  print: '<path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>', upload: '<path d="M12 16V5M7 9l5-5 5 5M4 20h16"/>',
  transfer: '<path d="M4 8h15l-4-4M20 16H5l4 4"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  pin: '<path d="M12 21s7-6 7-11.500a7 7 0 0 0-14 0C5 15 12 21 12 21Z"/><circle cx="12" cy="9.500" r="2.500"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  dot: '<circle cx="12" cy="12" r="3"/>',
  // From js/ui.js:4-7
  tables: '<path d="M3 9h18M5 9v10M19 9v10M8 13h8"/>',
  recipes: '<path d="M5 4h11l3 3v13H5z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
  appointments: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4M9 14h2M14 14h2"/>',
  patients: '<circle cx="12" cy="7" r="3.500"/><path d="M5 21c0-4 3-7 7-7s7 3 7 7"/><path d="M12 17v3M10.500 18.500h3"/>',
  prescriptions: '<path d="M7 20V4h5a4 4 0 0 1 0 8H7M12 12l7 8M19 14l-6 6"/>',
  jobs: '<path d="M14 6a4 4 0 0 0 5 5l-8.500 8.500a2.100 2.100 0 0 1-3-3L16 8"/><path d="M14 6l3-3 1 3 3 1-2 4"/>',
  reservations: '<path d="M3 19V6M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="12" r="2"/>',
  rooms: '<path d="M6 21V4h12v17M3 21h18M14 12h.010"/>',
  promotions: '<path d="M4 4h8l8 8-8 8-8-8z"/><circle cx="8.500" cy="8.500" r="1"/>',
  serials: '<path d="M4 6v12M7 6v12M11 6v12M14 6v12M17 6v12M20 6v12"/>',
  finance: '<path d="M4 20V4M4 20h16M8 16l4-5 3 3 5-7"/>',
  commissions: '<circle cx="8" cy="8" r="2"/><circle cx="16" cy="16" r="2"/><path d="M18 6 6 18"/>',
  // Hardware store
  hardware: '<path d="M14.500 4.500 19 9l-2.500 2.500-4.500-4.500"/><path d="M6 6.500C8.500 4 12 3 14.500 4.500L10 9 6 6.500Z"/><path d="m11.500 7.500 1.500 1.500L6 20H3v-3l8.500-9.500Z"/>',
  quotations: '<path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>',
  building: '<path d="M3 6h18v12H3zM3 10h18M3 14h18M9 6v4M15 6v4M6 10v4M12 10v4M18 10v4M9 14v4M15 14v4"/>',
  electrical: '<path d="M13 3 5 13.500h6L10 21l8-10.500h-6L13 3Z"/>',
  plumbing: '<path d="M4 9h9a4 4 0 0 1 4 4v1M4 14h7a1 1 0 0 1 1 1v0M4 7v9M10 9V5M7 5h6M11 15h7"/><path d="M15 17.500s-1.500 1.700-1.500 2.500a1.500 1.500 0 0 0 3 0c0-.8-1.500-2.500-1.500-2.500Z"/>',
  paint: '<rect x="4" y="4" width="14" height="5" rx="1"/><path d="M18 6.500h2.500V12H12v3M10.500 15h3v6h-3z"/>',
  tools: '<path d="M14 6a4 4 0 0 0 5 5l-8.500 8.500a2.100 2.100 0 0 1-3-3L16 8"/><path d="m4 4 5 5M3 6l3-3"/>',
  refund: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
};

export interface IconProps {
  name: string;
  size?: number;
}

export function Icon({ name, size = 18 }: IconProps) {
  const path = ICONS[name] || ICONS.dot;
  return (
    <svg
      className="ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: path }}
    />
  );
}
