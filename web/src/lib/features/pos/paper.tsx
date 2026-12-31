// A4 business papers: invoice, quotation and customer statement. One description of
// the paper draws both what is shown and printed on screen and the PDF file.
import { fmtDate } from '../../format';
import { money } from '../../currency';
import { Catalog } from '../../shared';
import type { BootstrapPayload } from '../../tenant';

export interface PaperColumn { label: string; num?: boolean; w: number } // w: share of the page width
export interface Paper {
  title: string; no: string; status?: string;
  to: string[];
  meta: Array<[string, string]>;
  columns: PaperColumn[];
  rows: string[][];
  totals: Array<[string, string, boolean?]>;
  notes?: string;
  sign?: string;
}
export interface PaperItem {
  name: string; qty: number; unit?: string; price: number; taxRate?: number;
}
export interface PaperBill {
  subtotal: number; discount: number; taxable: number; tax: number; charges?: number; total: number;
}
const r2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;

export const itemColumns: PaperColumn[] = [
  { label: 'No.', w: 7 }, { label: 'Item', w: 41 }, { label: 'Quantity', num: true, w: 15 },
  { label: 'Price', num: true, w: 15 }, { label: 'GST', num: true, w: 7 }, { label: 'Amount', num: true, w: 15 },
];
export const itemRows = (items: PaperItem[]): string[][] => items.map((i, k) => [
  String(k + 1), i.name, `${i.qty} ${Catalog.unitName(i.unit || '')}`.trim(), money(i.price), `${Number(i.taxRate || 0)}%`, money(r2(i.price * i.qty)),
]);
export function billTotals(b: PaperBill): Paper['totals'] {
  return [
    ['Subtotal', money(b.subtotal)],
    ...(b.discount > 0 ? [['Discount', `- ${money(b.discount)}`] as [string, string]] : []),
    ['Taxable amount', money(b.taxable)],
    ['GST', money(b.tax)],
    ...(b.charges ? [['Extra charges', money(b.charges)] as [string, string]] : []),
    ['Total', money(b.total), true],
  ];
}
const senderLines = (t: BootstrapPayload): string[] => {
  const b = t.business, branch = t.branch;
  return [
    branch?.isHead === false ? branch.name : '',
    branch?.address || b.address, [branch?.phone || b.phone, b.email].filter(Boolean).join(', '),
    b.gstNo ? `GST / TPN No: ${b.gstNo}` : '',
  ].filter(Boolean) as string[];
};

export function PaperView({ paper: d, tenant }: { paper: Paper; tenant: BootstrapPayload }) {
  return (
    <div id="print-area">
      <div className="doc paper">
        <div className="paper-head">
          <div>
            {tenant.business.logo ? <img className="paper-logo" src={tenant.business.logo} alt="" /> : null}
            <b className="paper-biz">{tenant.business.name}</b>
            {senderLines(tenant).map((l) => <div key={l}>{l}</div>)}
          </div>
          <div className="paper-title">
            <h2>{d.title}</h2>
            <div className="mono strong">{d.no}</div>
            {d.status ? <div>{d.status}</div> : null}
          </div>
        </div>
        <div className="paper-head">
          <div><span className="dim">To</span>{d.to.filter(Boolean).map((l, i) => <div key={i} className={i ? '' : 'strong'}>{l}</div>)}</div>
          <table className="paper-meta"><tbody>
            {d.meta.filter((m) => m[1]).map(([k, v]) => <tr key={k}><td className="dim">{k}</td><td>{v}</td></tr>)}
          </tbody></table>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr>{d.columns.map((c) => <th key={c.label} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
            <tbody>
              {d.rows.length ? d.rows.map((r, i) => (
                <tr key={i}>{r.map((x, j) => <td key={j} className={d.columns[j]!.num ? 'num mono' : ''}>{x}</td>)}</tr>
              )) : <tr><td colSpan={d.columns.length} className="empty-state">Nothing in this period.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="paper-totals">
          {d.totals.map(([k, v, big]) => <div key={k} className={big ? 'big' : ''}><span>{k}</span><span className="mono">{v}</span></div>)}
        </div>
        {d.notes ? <p className="paper-notes">{d.notes}</p> : null}
        {d.sign ? <div className="paper-sign"><span>{d.sign}</span><span>For {tenant.business.name}</span></div> : null}
      </div>
    </div>
  );
}

// jsPDF is only downloaded when somebody asks for a PDF.
export async function paperPdf(d: Paper, tenant: BootstrapPayload): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const L = 14, W = 182, R = L + W, BOTTOM = 280;
  let y = 18;
  const put = (s: string, x: number, size = 9, bold = false, right = false) => {
    doc.setFontSize(size); doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(s, x, y, right ? { align: 'right' } : undefined);
  };
  const logo = tenant.business.logo;
  if (/^data:image\/(png|jpe?g)/.test(logo || '')) {
    try { const p = doc.getImageProperties(logo), h = 14; doc.addImage(logo, p.fileType, L, y - 5, Math.min(50, h * p.width / p.height), h); y += 14; } catch { /* the logo is optional */ }
  }
  const top = y;
  put(tenant.business.name, L, 14, true); y += 6;
  for (const l of senderLines(tenant)) for (const part of doc.splitTextToSize(l, 100) as string[]) { put(part, L); y += 4.5; }
  const after = y;
  y = top; put(d.title, R, 14, true, true); y += 6; put(d.no, R, 10, true, true); y += 5;
  if (d.status) { put(d.status, R, 9, false, true); y += 5; }
  y = Math.max(after, y) + 4;
  const block = y;
  put('To', L, 8); y += 4.5;
  d.to.filter(Boolean).forEach((l, i) => { doc.setFontSize(9); for (const part of doc.splitTextToSize(l, 95) as string[]) { put(part, L, 9, !i); y += 4.5; } });
  const left = y; y = block;
  for (const [k, v] of d.meta.filter((m) => m[1])) { put(k, 130, 9); put(v, R, 9, false, true); y += 4.5; }
  y = Math.max(left, y) + 4;

  const total = d.columns.reduce((s, c) => s + c.w, 0);
  let x = L;
  const cols = d.columns.map((c) => { const w = W * c.w / total; const at = { x, w, num: c.num }; x += w; return at; });
  const head = () => {
    doc.setFillColor(240, 242, 245); doc.rect(L, y - 4.5, W, 7, 'F');
    d.columns.forEach((c, i) => put(c.label, c.num ? cols[i]!.x + cols[i]!.w - 1.5 : cols[i]!.x + 1.5, 8.5, true, c.num)); y += 7;
  };
  const room = (h: number, table = false) => { if (y + h > BOTTOM) { doc.addPage(); y = 18; if (table) head(); } };
  head();
  for (const r of d.rows) {
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    const cells = r.map((s, i) => doc.splitTextToSize(s, cols[i]!.w - 3) as string[]), h = Math.max(...cells.map((c) => c.length)) * 4.2 + 2;
    room(h, true); const start = y;
    cells.forEach((lines, i) => lines.forEach((s, n) => { y = start + n * 4.2; put(s, cols[i]!.num ? cols[i]!.x + cols[i]!.w - 1.5 : cols[i]!.x + 1.5, 9, false, cols[i]!.num); }));
    y = start + h; doc.setDrawColor(226, 229, 234); doc.line(L, y - 4.2, R, y - 4.2);
  }
  y += 3; room(d.totals.length * 5.5 + 4);
  for (const [k, v, big] of d.totals) { put(k, 125, big ? 11 : 9, big); put(v, R - 1.5, big ? 11 : 9, big, true); y += big ? 7 : 5.5; }
  if (d.notes) { y += 3; doc.setFontSize(9); for (const l of doc.splitTextToSize(d.notes, W) as string[]) { room(5); put(l, L); y += 4.5; } }
  if (d.sign) { room(26); y += 18; doc.setDrawColor(120, 120, 120); doc.line(L, y - 4, L + 60, y - 4); doc.line(R - 60, y - 4, R, y - 4); put(d.sign, L, 8.5); put(`For ${tenant.business.name}`, R, 8.5, false, true); }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); y = 290; put(`Page ${i} of ${n}`, R, 8, false, true); }
  doc.save(`${d.no || d.title}.pdf`.replace(/[^\w.-]+/g, '-'));
}
export const paperDate = (s?: string | null) => (s ? fmtDate(s) : '');
