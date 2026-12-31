// Ported one-for-one from script.js:114 (netOf, sumOf), js/api.js:85-87
// (keepsStock, stockText, isLow), and the inline shortDay in script.js.
import { Pricing } from '../../lib/shared';
import type { DashProduct, DashSale } from './types';

const round2 = Pricing.round2;

export const netOf = (t: DashSale): number => round2(t.total - (t.refunded || 0));

export function sumOf<T>(list: T[], field: keyof T | ((x: T) => number)): number {
  return round2(list.reduce((s, x) => {
    const v = typeof field === 'function' ? field(x) : (x[field] as unknown as number);
    return s + (Number(v) || 0);
  }, 0));
}

export const keepsStock = (p: DashProduct): boolean =>
  p.active && p.kind !== 'service' && p.tracking !== 'none'
  && !p.packProductId && !p.hasVariants && !(p.recipe || []).length;

export const isLow = (p: DashProduct): boolean =>
  keepsStock(p)
  && p.stock <= Number(p.minStock || 0)
  && (Number(p.minStock) > 0 || p.stock <= 0);

export const shortDay = (iso: string): string =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
