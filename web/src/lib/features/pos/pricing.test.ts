import { describe, expect, it, beforeAll } from 'vitest';
// Vite's ?raw import ships the file's text into the bundle. Using the real UMD
// here is the Phase 4 gate: priced/billOf must match shared/pricing.js — the
// same file the server loads — to the chhertum.
import pricingSrc from '../../../../../shared/pricing.js?raw';

beforeAll(() => {
  // Evaluate the UMD against our own module/exports so the factory's return
  // value is what we install on window.Pricing, replacing the stub in
  // src/test/setup.ts for this suite.
  const mod: { exports: unknown } = { exports: {} };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function('module', 'exports', pricingSrc)(mod, mod.exports);
  (globalThis as unknown as { window: { Pricing: unknown } }).window.Pricing = mod.exports as never;
});

// Dynamically import so the beforeAll runs first and lib/shared sees the real
// Pricing when it captures window.Pricing into its module-level const.
async function loadPos() {
  const mod = await import('./pricing');
  return mod;
}

const world = {
  today: '2026-01-15',
  settings: { gstRegistered: true },
  pricing: { Retail: 0, Wholesale: 5 },
  customers: [
    { id: 'c1', name: 'Alice',    type: 'Retail' },
    { id: 'c2', name: 'Big Shop', type: 'Wholesale' },
  ],
  products: [
    { id: 'p1', name: 'Rice 5 kg', sellPrice: 500, taxId: 't1' },
    { id: 'p2', name: 'Soap',      sellPrice: 60,  taxId: 't1' },
    { id: 'p3', name: 'Pizza',     sellPrice: 300, taxId: 't1', modifierGroups: ['g1'] },
    { id: 'p4', name: 'Milk',      sellPrice: 100, taxId: 't2', category: 'Dairy' },
  ],
  modifierGroups: [
    { id: 'g1', name: 'Toppings', minPick: 0, maxPick: 2, options: [
      { name: 'Cheese', price: 50 },
      { name: 'Olives', price: 30 },
    ]},
  ],
  promotions: [
    { id: 'promo1', name: '10% off dairy', scope: 'category', target: 'Dairy', percent: 10,
      starts: '2026-01-01', ends: '2026-12-31', active: true },
  ],
  taxrates: [
    { id: 't1', rate: 7,  mode: 'exclusive', active: true, isDefault: true, effectiveDate: '2024-01-01' },
    { id: 't2', rate: 10, mode: 'inclusive', active: true,                    effectiveDate: '2024-01-01' },
  ],
};

describe('priced()', () => {
  it('prices a plain line at list price, GST charged on it', async () => {
    const { priced } = await loadPos();
    const x = priced({ productId: 'p1', qty: 2, discount: 0 }, world as never);
    expect(x.price).toBe(500);
    expect(x.qty).toBe(2);
    expect(x.discount).toBe(0);
    expect(x.taxRate).toBe(7);
    expect(x.inclusive).toBe(false);
    expect(x.promo).toBeNull();
  });

  it('adds modifier price into the unit price', async () => {
    const { priced } = await loadPos();
    const x = priced({
      productId: 'p3', qty: 1, discount: 0,
      modifiers: [{ groupId: 'g1', option: 'Cheese' }, { groupId: 'g1', option: 'Olives' }],
    }, world as never);
    expect(x.price).toBe(380);
  });

  it('applies the best promotion and caps the manual discount at line gross', async () => {
    const { priced } = await loadPos();
    const x = priced({ productId: 'p4', qty: 3, discount: 999 }, world as never);
    expect(x.promo?.id).toBe('promo1');
    expect(x.discount).toBe(300);
  });

  it('falls back to a safe "Removed item" when the product is gone', async () => {
    const { priced } = await loadPos();
    const x = priced({ productId: 'gone', qty: 1, discount: 0 }, world as never);
    expect(x.name).toBe('Removed item');
    expect(x.price).toBe(0);
  });
});

describe('billOf()', () => {
  it('matches shared/pricing.js to the chhertum: two lines, retail, no bill discount', async () => {
    const { billOf } = await loadPos();
    const bill = billOf(
      { cart: [
        { productId: 'p1', qty: 2, discount: 0 },
        { productId: 'p2', qty: 3, discount: 0 },
      ], customerId: 'c1' },
      world as never,
    );
    // subtotal = 500*2 + 60*3 = 1180; GST (7% exclusive) = 82.60; total = 1262.60.
    expect(bill.subtotal).toBe(1180);
    expect(bill.tax).toBe(82.6);
    expect(bill.total).toBe(1262.6);
    expect(bill.custType).toBe('Retail');
  });

  it('spreads the wholesale tier discount across lines before GST', async () => {
    const { billOf } = await loadPos();
    const bill = billOf(
      { cart: [{ productId: 'p1', qty: 2, discount: 0 }], customerId: 'c2' },
      world as never,
    );
    // tier 5% of 1000 = 50. GST is charged on 950, not 1000.
    expect(bill.adjust.tierAmt).toBe(50);
    expect(bill.discount).toBe(50);
    expect(bill.tax).toBe(66.5);
    expect(bill.total).toBe(1016.5);
  });

  it('adds extra charges after discount + GST, without GSTing them', async () => {
    const { billOf } = await loadPos();
    const bill = billOf(
      { cart: [{ productId: 'p2', qty: 1, discount: 0 }], customerId: 'c1', charges: 10 },
      world as never,
    );
    // 60 + 7% = 64.20, + 10 charges = 74.20.
    expect(bill.charges).toBe(10);
    expect(bill.total).toBe(74.2);
  });

  it('inclusive tax keeps the posted price as the line total', async () => {
    const { billOf } = await loadPos();
    const bill = billOf(
      { cart: [{ productId: 'p4', qty: 1, discount: 0 }], customerId: 'c1' },
      world as never,
    );
    // Promo is -10% on 100 = 10 off; line total = 90 inclusive-of-10%.
    expect(bill.lines[0]!.total).toBe(90);
    expect(bill.lines[0]!.taxable + bill.lines[0]!.tax).toBeCloseTo(90, 10);
  });

  it('no customer selected = no tier discount', async () => {
    const { billOf } = await loadPos();
    const bill = billOf(
      { cart: [{ productId: 'p1', qty: 1, discount: 0 }], customerId: '' },
      world as never,
    );
    expect(bill.custType).toBe('');
    expect(bill.adjust.tierAmt).toBe(0);
  });

  it('empty cart totals to zero', async () => {
    const { billOf } = await loadPos();
    const bill = billOf({ cart: [], customerId: '' }, world as never);
    expect(bill.total).toBe(0);
    expect(bill.lines).toEqual([]);
  });
});

describe('cartData()', () => {
  it('strips UI-only fields (payLines, key)', async () => {
    const { cartData } = await loadPos();
    const data = cartData({
      cart: [{ productId: 'p1', qty: 1, discount: 0 }],
      payLines: [{ method: 'Cash', amount: 500 }],
      key: 'k-123',
      customerId: 'c1',
      orderType: 'Walk-in',
      billDiscount: { type: 'percent', value: 0 },
      charges: 0,
    });
    expect(Object.keys(data).sort()).toEqual([
      'activeOrderId', 'appointmentId', 'billDiscount', 'cart',
      'charges', 'customerId', 'dueDate', 'orderType', 'prescriptionId', 'priceLevel',
    ]);
    expect((data as unknown as { key?: string }).key).toBeUndefined();
    expect((data as unknown as { payLines?: unknown[] }).payLines).toBeUndefined();
  });
});

describe('payDue()', () => {
  it('= grand total - sum of payment lines, rounded to chhertum', async () => {
    const { payDue } = await loadPos();
    const due = payDue(
      { cart: [{ productId: 'p1', qty: 1, discount: 0 }],
        payLines: [{ method: 'Cash', amount: 300 }],
        key: 'k', customerId: '', orderType: 'Walk-in' },
      world as never,
    );
    // 500 + 7% = 535; paid 300; due 235.
    expect(due).toBe(235);
  });
});

describe('units and wholesale prices', () => {
  const store = {
    ...world,
    customers: [{ id: 'w1', name: 'Builder', type: 'Wholesale' }],
    products: [{ id: 'wire', name: 'Wire', unit: 'm', sellPrice: 30, wholesalePrice: 26, taxId: 't1', units: [
      { id: 'roll', unit: 'roll', factor: 100, sellPrice: 2800 }, { id: 'box', unit: 'box', factor: 12 },
    ] }],
  };
  it('uses the price of the unit, or works it out from what is inside', async () => {
    const { priced } = await loadPos();
    const at = (unitId?: string, level?: 'retail' | 'wholesale') => priced({ productId: 'wire', unitId, qty: 1, discount: 0 }, store as never, level);
    expect(at()).toMatchObject({ price: 30, factor: 1, unit: 'm' });
    expect(at('roll')).toMatchObject({ price: 2800, factor: 100, unit: 'roll' });
    expect(at('box').price).toBe(360);
    expect(at('roll', 'wholesale').price).toBe(2600);
  });
  it('does not take the customer-type discount off wholesale prices again', async () => {
    const { billOf } = await loadPos();
    const cart = [{ productId: 'wire', qty: 10, discount: 0 }], pricing = { Wholesale: 10 };
    expect(billOf({ cart, customerId: 'w1' }, { ...store, pricing } as never).adjust.tierAmt).toBe(30);
    expect(billOf({ cart, customerId: 'w1', priceLevel: 'wholesale' }, { ...store, pricing } as never)).toMatchObject({ subtotal: 260, discount: 0 });
  });
});
