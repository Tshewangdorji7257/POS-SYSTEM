// Pure POS pricing. Ports js/pos.js:priced (10), billOf (14) and cartData (75)
// as functions that take their world explicitly, so they are unit-testable and
// never read a global. shared/pricing.js is still the single source of truth for
// the math — this file only shapes cart lines into what Pricing.computeBill
// wants, and shapes the result back into what the UI shows.

import { Pricing, type PricingBill, type PricingPromotion, type PricingTaxRate } from '../../lib/shared';

export type BillDiscountType = 'percent' | 'value';
export interface BillDiscount { type: BillDiscountType; value: number }

export interface ModifierOption { groupId: string; option: string }

export interface ModifierGroupOption { name: string; price: number }
export interface ModifierGroup { id: string; name: string; options: ModifierGroupOption[]; minPick: number; maxPick: number; active?: boolean | 0 | 1 }

export interface Product {
  id: string;
  parentId?: string | null;
  name: string;
  sellPrice: number;
  category?: string;
  taxId?: string | null;
  modifierGroups?: string[];
  tracking?: 'none' | 'batch' | 'serial';
  hasVariants?: boolean | 0 | 1;
  stock?: number;
  untracked?: boolean | 0 | 1;
  unit?: string;
  attrs?: Record<string, string>;
  active?: boolean | 0 | 1;
  barcode?: string;
  sku?: string;
  image?: string;
  sellable?: boolean | 0 | 1;
}

export interface CartLine {
  productId: string;
  qty: number;
  discount: number;
  modifiers?: ModifierOption[];
  serials?: string[];
  note?: string;
  batchId?: string;
  staffId?: string;
  orderItemId?: string;
}

export interface PosUiState {
  cart: CartLine[];
  payLines: PaymentLine[];
  key: string;
  customerId: string;
  orderType: string;
  billDiscount?: BillDiscount;
  charges?: number;
  activeOrderId?: string;
  appointmentId?: string;
  prescriptionId?: string;
}

export interface PaymentLine {
  method: string;
  amount: number;
  cashReceived?: number | string;
  changeGiven?: number;
  bankName?: string;
  journalNo?: string;
  remarks?: string;
  auto?: boolean;
}

export interface CustomerLite { id: string; name: string; type: string; points?: number; active?: boolean | 0 | 1 }

export interface PosWorld {
  products: Product[];
  modifierGroups: ModifierGroup[];
  promotions: PricingPromotion[];
  taxrates: PricingTaxRate[];
  customers: CustomerLite[];
  pricing: Record<string, number | string>;
  settings: { gstRegistered?: boolean | 0 | 1 };
  today: string;
}

export interface PricedLine {
  p: Product;
  name: string;
  price: number;
  qty: number;
  promo: PricingPromotion | null;
  discount: number;
  taxRate: number;
  inclusive: boolean;
}

const round2 = (n: number) => Math.round(Number((Number(n) * 100).toPrecision(12))) / 100;

export function optionPrice(_p: Product, mods: ModifierOption[] | undefined, groups: ModifierGroup[]): number {
  if (!mods || !mods.length) return 0;
  void _p;
  return round2(mods.reduce((s, m) => {
    const g = groups.find((x) => x.id === m.groupId);
    const o = g && g.options.find((x) => x.name === m.option);
    return s + (o ? o.price : 0);
  }, 0));
}

// Port of js/pos.js:10 — one cart line priced the way the server prices it.
export function priced(c: CartLine, world: PosWorld): PricedLine {
  const found = world.products.find((x) => x.id === c.productId);
  const p: Product = found || ({ id: c.productId, name: 'Removed item', sellPrice: 0 } as Product);
  const price = round2(p.sellPrice + optionPrice(p, c.modifiers, world.modifierGroups));
  const promo = Pricing.promotionFor(world.promotions, p, world.today);
  const tax = Pricing.taxFor(p.taxId ?? null, world.taxrates, world.today, world.settings.gstRegistered !== false);
  const qty = Number(c.qty) || 0;
  return {
    p,
    name: p.name,
    price,
    qty,
    promo,
    discount: Pricing.lineDiscount(price, qty, Number(c.discount) || 0, promo),
    taxRate: tax.rate,
    inclusive: tax.inclusive,
  };
}

export interface BillResult extends PricingBill { custType: string }

// Port of js/pos.js:14 — billOf(u) with world passed in instead of S.cur.
export function billOf(u: Pick<PosUiState, 'cart' | 'customerId' | 'billDiscount' | 'charges'>, world: PosWorld): BillResult {
  const cust = world.customers.find((c) => c.id === u.customerId);
  const bdRaw = u.billDiscount;
  const bd = bdRaw && Number(bdRaw.value) > 0
    ? { type: (bdRaw.type === 'percent' ? 'percent' : 'value') as BillDiscountType, value: Number(bdRaw.value) }
    : null;
  const lines = (u.cart || []).map((c) => priced(c, world));
  const tierPct = cust ? Number(world.pricing[cust.type]) || 0 : 0;
  const bill = Pricing.computeBill(lines, { tierPct, billDiscount: bd, charges: Number(u.charges) || 0 });
  return { custType: cust ? cust.type : '', ...bill };
}

// Port of js/pos.js:75 — the slice of UI state sent to /held and /sales.
export function cartData(u: PosUiState): Pick<
  PosUiState,
  'cart' | 'customerId' | 'orderType' | 'billDiscount' | 'charges' | 'activeOrderId' | 'appointmentId' | 'prescriptionId'
> {
  const { cart, customerId, orderType, billDiscount, charges, activeOrderId, appointmentId, prescriptionId } = u;
  return { cart, customerId, orderType, billDiscount, charges, activeOrderId, appointmentId, prescriptionId };
}

// Convenience: payment math used by auto-pay, split UI, and Checkout button.
export const grandTotal = (u: PosUiState, world: PosWorld): number => billOf(u, world).total;
export const payDue = (u: PosUiState, world: PosWorld): number =>
  round2(grandTotal(u, world) - u.payLines.reduce((s, p) => s + (Number(p.amount) || 0), 0));
