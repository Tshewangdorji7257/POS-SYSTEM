// Ports js/api.js:99-100 csvCell / toCsv + script.js:371 downloadBlob. CSV
// is the import/export format for Products and (later) Stock. Values that
// start with a formula character are prefixed with ' so Excel doesn't run
// them. BOM at the start makes Excel open UTF-8 correctly.

export function csvCell(x: unknown): string {
  let s = String(x ?? '');
  if (/^[=+@\t\r]|^-(?![\d.]+$)/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCsv(heads: string[], rows: Array<Array<unknown>>): string {
  return '\ufeff' + [heads, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

// Ports js/stock.js:parseCsv (71). Respects RFC 4180 double-quoted cells and
// semicolon-separated files (detected on the first line). Strips the BOM.
export function parseCsv(input: string): string[][] {
  let text = input.replace(/^\ufeff/, '');
  const first = text.split('\n')[0];
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += c;
    } else if (c === '"' && !cell) {
      quoted = true;
    } else if (c === sep) {
      row.push(cell); cell = '';
    } else if (c === '\n') {
      row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, '')); rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}

export function downloadBlob(content: string, filename: string, mime: string = 'text/csv'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
