// The other units one product is bought and sold in, with its own conversion for each.
import { Icon } from '../../../components/Icon';
import { Catalog } from '../../shared';
import { money } from '../../currency';

export interface UnitRow { unit: string; factor: string; sellPrice: string; wholesalePrice: string; barcode: string }

export function UnitsEditor({ base, sellPrice, rows, onChange }: { base: string; sellPrice: number; rows: UnitRow[]; onChange: (r: UnitRow[]) => void }) {
  const set = (n: number, more: Partial<UnitRow>) => onChange(rows.map((r, j) => (j === n ? { ...r, ...more } : r)));
  const free = Catalog.HARDWARE_UNITS.filter((u) => u !== base && !rows.some((r) => r.unit === u)), own = Catalog.unitName(base);
  return (
    <>
      <div className="section-title">Other units</div>
      <p className="hint">Stock is counted in {own}. Add the other units this product is bought or sold in, and how many {own} are in one of them. Leave a price blank to work it out from the price per {own}.</p>
      {rows.map((r, n) => (
        <div className="goods-row" key={n}><div className="line-row">
          <label>1 <select aria-label="Other unit" value={r.unit} onChange={(e) => set(n, { unit: e.target.value })}>
            {[r.unit, ...free].map((u) => <option key={u} value={u}>{Catalog.unitName(u)}</option>)}
          </select></label>
          <label>= <input className="num-in" type="number" min={0} step="any" required aria-label={`How many ${own} in one ${Catalog.unitName(r.unit)}`} value={r.factor} onChange={(e) => set(n, { factor: e.target.value })} /> {own}</label>
          <label>Retail <input className="num-in" type="number" min={0} step="0.01" aria-label="Unit retail price" placeholder={Number(r.factor) ? String(Math.round(sellPrice * Number(r.factor) * 100) / 100) : ''} value={r.sellPrice} onChange={(e) => set(n, { sellPrice: e.target.value })} /></label>
          <label>Wholesale <input className="num-in" type="number" min={0} step="0.01" aria-label="Unit wholesale price" value={r.wholesalePrice} onChange={(e) => set(n, { wholesalePrice: e.target.value })} /></label>
          <input aria-label="Unit barcode" placeholder="Barcode on this unit" maxLength={60} value={r.barcode} onChange={(e) => set(n, { barcode: e.target.value })} />
          <button type="button" className="icon-btn sm" aria-label="Remove unit" onClick={() => onChange(rows.filter((_, j) => j !== n))}><Icon name="x" size={16} /></button>
          {Number(r.factor) > 0 ? <small className="dim">1 {Catalog.unitName(r.unit)} = {r.factor} {own}, sold at {money(r.sellPrice === '' ? sellPrice * Number(r.factor) : Number(r.sellPrice))}</small> : null}
        </div></div>
      ))}
      {free.length && rows.length < 12 ? <button type="button" className="btn sm outline" onClick={() => onChange([...rows, { unit: free.find((u) => u === 'box') || free[0]!, factor: '', sellPrice: '', wholesalePrice: '', barcode: '' }])}><Icon name="plus" size={16} />Add a unit</button> : null}
    </>
  );
}
