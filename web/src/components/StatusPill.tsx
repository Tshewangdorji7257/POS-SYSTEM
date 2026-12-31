// From script.js:291:
//   <span class="pill status-${String(s).split(' ')[0]}">{s}</span>
// The first word of the status is the CSS class (so "Partially Refunded" -> status-Partially).
// Every status string in the app maps to a class enumerated in style.css — do not
// try to normalize these; the colour map depends on exact first-word spellings.

export interface StatusPillProps {
  status: string;
}

export function StatusPill({ status }: StatusPillProps) {
  const first = String(status).split(' ')[0] || 'Unknown';
  return <span className={`pill status-${first}`}>{status}</span>;
}
