// Stock helpers shared across products / inventory / purchases / serials. Ports
// of the small functions in js/api.js (isLow, keepsStock, stockText) and
// script.js (marginOf, marginHTML) plus js/stock.js (stockPill, nounOf,
// seesCost, catOf). Kept as pure functions so individual tests don't need the
// whole screen.

import { Catalog } from '../../shared';

export interface StockProduct {
  id: string;
  name: string;
  category?: string;
  parentId?: string | null;
  active?: boolean | 0 | 1;
  untracked?: boolean | 0 | 1;
  stock?: number;
  minStock?: number;
  unit?: string;
  kind?: string;
  hasVariants?: boolean | 0 | 1;
  sellPrice?: number;
  wholesalePrice?: number | null;
  description?: string;
  units?: Array<{ id: string; unit: string; factor: number; sellPrice?: number | null; wholesalePrice?: number | null; barcode?: string | null }>;
  purchasePrice?: number;
  avgCost?: number;
  image?: string;
  barcode?: string;
  sku?: string;
  brand?: string;
  genericName?: string;
  sellable?: boolean | 0 | 1;
  restricted?: boolean | 0 | 1;
  packProductId?: string | null;
  packQty?: number;
  recipe?: unknown[];
  taxId?: string | null;
  supplierId?: string | null;
  attrs?: Record<string, string>;
  tracking?: 'qty' | 'batch' | 'serial' | 'none';
  warrantyMonths?: number | null;
}

const round2 = (n: number) => Math.round(Number((Number(n) * 100).toPrecision(12))) / 100;

export const catOf = (p: StockProduct): string => (p.category || '').trim() || 'Uncategorized';
// Items whose own stock is counted (js/api.js keepsStock): not services, packs, recipes or parents of variants.
export const keepsStock = (p: StockProduct): boolean =>
  !!p.active && p.kind !== 'service' && p.tracking !== 'none' && !p.packProductId && !p.hasVariants && !(p.recipe || []).length;
export const isLow = (p: StockProduct): boolean =>
  keepsStock(p) && (p.stock ?? 0) <= Number(p.minStock || 0) && (Number(p.minStock) > 0 || (p.stock ?? 0) <= 0);
export const stockText = (p: StockProduct): string =>
  p.untracked ? (p.kind === 'service' ? 'Service' : 'Not counted') : `${p.stock ?? 0} ${Catalog.unitName(p.unit || '')}`.trim();
// "1 roll = 100 m"
export const unitText = (p: StockProduct): string =>
  (p.units || []).map((u) => `1 ${Catalog.unitName(u.unit)} = ${u.factor} ${Catalog.unitName(p.unit || '')}`).join(', ');

export interface Margin { m: number; pct: number }
export function marginOf(sell: number | undefined, cost: number | undefined): Margin {
  const sp = Number(sell) || 0;
  const m = round2(sp - (Number(cost) || 0));
  return { m, pct: sp ? round2((m / sp) * 100) : 0 };
}

// Noun used in the Add button on the Products screen — restaurants say
// "menu item", pharmacies say "medicine", etc. From js/stock.js:9.
const NOUNS: Record<string, string> = {
  Restaurant: 'menu item',
  Salon: 'service or product',
  Clinic: 'service or medicine',
  Pharmacy: 'medicine',
  Repair: 'part or product',
  Hotel: 'item or service',
};
export const nounOf = (businessType: string): string => NOUNS[businessType] || 'product';
