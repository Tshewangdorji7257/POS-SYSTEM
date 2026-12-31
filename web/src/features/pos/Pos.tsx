// Point of Sale screen. Ports js/pos.js:SCREENS.pos (131-162). Scope for 4b:
// cart + per-line qty/discount, bill discount + extra charges, split payments,
// change calc, scanner Enter path, idempotency key + expectedTotal conflict,
// finishSale -> receipt. Modifier/variant/serial pickers, holds and kitchen
// orders land in 4c. DOM mirrors the vanilla page class-for-class so style.css
// applies unchanged.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../components/Icon';
import { SearchBox } from '../../components/SearchBox';
import { Thumb } from '../../components/Thumb';
import { api, ApiFail } from '../../lib/api';
import { Catalog } from '../../lib/shared';
import { money } from '../../lib/currency';
import { initials } from '../../lib/format';
import { todayISO, nowTime } from '../../lib/time';
import { can } from '../../lib/permissions';
import { useSessionStore } from '../../store/session';
import { useUiStore } from '../../store/ui';
import type { BootstrapPayload } from '../../lib/tenant';
import type { CartLine, ModifierGroup, PaymentLine, PosUiState, PosWorld, Product } from './pricing';
import { billOf, cartData, grandTotal, payDue, priced } from './pricing';
import { usePosStore } from './store';
import { AddonsPicker, HoldPrompt, SerialsPicker, VariantPicker } from './modals';

interface HeldOrder { id: string; label: string; cart: CartLine[]; customerId: string; orderType: string; billDiscount?: PosUiState['billDiscount']; charges?: number }

const PAYMENT_METHODS = ['Cash', 'Card', ...Catalog.PAYMENTS.wallets, 'Bank', 'Credit'];
const DECIMAL_UNITS = ['kg', 'g', 'l', 'ml', 'm', 'hour'];

const r2 = (n: number) => Math.round(Number((Number(n) * 100).toPrecision(12))) / 100;
const payIcon = (m: string) =>
  m === 'Cash' ? 'cash' : m === 'Card' ? 'payments' : m === 'Bank' ? 'bank' : m === 'Credit' ? 'customers' : 'phone';
const sameLine = (c: CartLine, id: string) =>
  c.productId === id && !c.orderItemId && !(c.serials || []).length && !c.note && !c.batchId && !c.staffId && !(c.modifiers || []).length;

type ModalState =
  | { kind: 'variant'; parent: Product }
  | { kind: 'addons'; product: Product; groups: ModifierGroup[]; line?: CartLine; lineIndex?: number }
  | { kind: 'serials'; product: Product; line?: CartLine; lineIndex?: number }
  | { kind: 'hold' };

export function Pos() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const toast = useUiStore((s) => s.showToast);
  const nav = useNavigate();
  const qc = useQueryClient();
  const ui = usePosStore((s) => s.ui);
  const patch = usePosStore((s) => s.patch);
  const reset = usePosStore((s) => s.reset);
  const stashDraft = usePosStore((s) => s.stashDraft);
  const restoreDraft = usePosStore((s) => s.restoreDraft);
  const [modal, setModal] = useState<ModalState | null>(null);
  void qc;

  // Restore a persisted draft on mount; stash the live cart when leaving POS.
  // Mirrors js/ui.js:13-14 but with the draft persisted in localStorage so a
  // page reload doesn't lose a half-built sale.
  useEffect(() => { restoreDraft(); }, [restoreDraft]);
  useEffect(() => () => stashDraft(), [stashDraft]);

  // beforeunload warn when unsaved sale sits in the cart (js/start.js:22).
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (ui.cart.length || ui.payLines.length) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [ui.cart.length, ui.payLines.length]);

  const products = (tenant.products as unknown as Product[]) || [];
  const modifierGroups = (tenant.modifierGroups as unknown as ModifierGroup[]) || [];
  const promotions = tenant.promotions as unknown as PosWorld['promotions'];
  const taxrates = tenant.taxrates as unknown as PosWorld['taxrates'];
  const customers = (tenant.customers as unknown as PosWorld['customers']) || [];
  const heldOrders = (tenant.heldOrders as unknown as HeldOrder[]) || [];
  const settings = (tenant as unknown as { settings: { gstRegistered?: boolean; pricing?: Record<string, number> } }).settings;
  const world: PosWorld = useMemo(
    () => ({
      products,
      modifierGroups,
      promotions: promotions || [],
      taxrates: taxrates || [],
      customers,
      pricing: (settings?.pricing as unknown as Record<string, number>) || {},
      settings: { gstRegistered: settings?.gstRegistered !== false },
      today: todayISO(),
    }),
    [products, modifierGroups, promotions, taxrates, customers, settings],
  );

  const sellable = products.filter((p) => p.active && !p.parentId && (p as unknown as { sellable?: boolean }).sellable !== false);
  const childrenOf = useCallback((id: string) => products.filter((p) => p.parentId === id), [products]);
  const groupsOf = useCallback((p: Product) => (p.modifierGroups || [])
    .map((id) => modifierGroups.find((g) => g.id === id))
    .filter((g): g is ModifierGroup => !!g && g.active !== false), [modifierGroups]);
  const bill = billOf(ui, world);
  const remaining = payDue(ui, world);
  const count = r2(ui.cart.reduce((s, c) => s + (Number(c.qty) || 0), 0));
  const itemDisc = r2(ui.cart.reduce((s, c) => s + priced(c, world).discount, 0));
  const discOk = can(tenant, 'discount');
  const paid = ui.cart.length > 0 && remaining === 0 && (ui.payLines.length > 0 || bill.total === 0);

  const pushLine = useCallback((p: Product, more: Partial<CartLine> = {}) => {
    const cart = usePosStore.getState().ui.cart;
    const old = !more.serials && !more.staffId && !more.modifiers?.length ? cart.find((c) => sameLine(c, p.id)) : undefined;
    const next = old
      ? cart.map((c) => (c === old ? { ...c, qty: r2(Number(c.qty) + 1) } : c))
      : [...cart, { productId: p.id, qty: more.serials ? more.serials.length : 1, discount: 0, modifiers: [], ...more } satisfies CartLine];
    patch({ cart: next });
  }, [patch]);

  const addToCart = useCallback((id: string) => {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    if (p.hasVariants) { setModal({ kind: 'variant', parent: p }); return; }
    if (!p.untracked && (p.stock ?? 0) <= 0) { toast(`${p.name} is out of stock.`); return; }
    if (p.tracking === 'serial') { setModal({ kind: 'serials', product: p }); return; }
    const gs = groupsOf(p);
    if (gs.length) { setModal({ kind: 'addons', product: p, groups: gs }); return; }
    pushLine(p);
  }, [products, groupsOf, pushLine, toast]);

  const openLineOptions = useCallback((i: number) => {
    const c = ui.cart[i]; if (!c) return;
    const p = products.find((x) => x.id === c.productId);
    if (!p) return;
    if (p.tracking === 'serial') { setModal({ kind: 'serials', product: p, line: c, lineIndex: i }); return; }
    const gs = groupsOf(p);
    if (gs.length && !c.orderItemId) { setModal({ kind: 'addons', product: p, groups: gs, line: c, lineIndex: i }); return; }
  }, [ui.cart, products, groupsOf]);

  const setCartQty = (i: number, v: string) => {
    const c = ui.cart[i]; if (!c) return;
    const p = products.find((x) => x.id === c.productId);
    const unit = p?.unit || '';
    let q = Number(v);
    q = DECIMAL_UNITS.includes(unit) ? Math.round(q * 1000) / 1000 : Math.round(q);
    if (!(q > 0)) q = DECIMAL_UNITS.includes(unit) ? 0.1 : 1;
    patch({ cart: ui.cart.map((x, j) => (j === i ? { ...x, qty: q } : x)) });
  };
  const stepCartQty = (i: number, d: number) => {
    const c = ui.cart[i]; if (!c) return;
    setCartQty(i, String(Math.max(d < 0 ? Math.min(1, c.qty) : 0, Number(c.qty) + d)));
  };
  const setCartDiscount = (i: number, v: string) => {
    if (!discOk) { toast("You don't have permission to give discounts."); return; }
    const c = ui.cart[i]; if (!c) return;
    const x = priced(c, world);
    const d = r2(Math.min(x.price * x.qty, Math.max(0, Number(v) || 0)));
    patch({ cart: ui.cart.map((y, j) => (j === i ? { ...y, discount: d } : y)) });
  };
  const removeCartLine = (i: number) => {
    const next = ui.cart.filter((_, j) => j !== i);
    patch({ cart: next, payLines: next.length ? ui.payLines : [] });
  };
  const cancelOrder = () => { reset(); };

  // Payment lines
  const quickPay = (method: string) => {
    if (!ui.cart.length) return;
    if (method === 'Credit' && !ui.customerId) { toast('Select a customer before adding a credit payment.'); return; }
    let lines = ui.payLines;
    if (lines.length === 1 && lines[0].auto) lines = [];
    const due = r2(grandTotal(ui, world) - lines.reduce((s, p) => s + (Number(p.amount) || 0), 0));
    if (lines.length && due <= 0) { toast('The bill is already covered. Lower an amount first to split it.'); return; }
    const line: PaymentLine = { method, amount: due, cashReceived: '', bankName: '', journalNo: '', remarks: '', auto: !lines.length && method !== 'Credit' };
    patch({ payLines: [...lines, line] });
  };
  const setPayAmount = (i: number, v: string) => {
    const amt = r2(Math.max(0, Number(v) || 0));
    patch({
      payLines: ui.payLines.map((p, j) => (j === i ? { ...p, amount: amt, auto: false, changeGiven: p.method === 'Cash' && Number(p.cashReceived) > amt ? r2(Number(p.cashReceived) - amt) : 0 } : p)),
    });
  };
  const setPayField = (i: number, k: keyof PaymentLine, v: string) => {
    patch({
      payLines: ui.payLines.map((p, j) => {
        if (j !== i) return p;
        const next: PaymentLine = { ...p, [k]: v };
        if (k === 'cashReceived') {
          const rec = Number(v) || 0;
          next.changeGiven = next.method === 'Cash' && rec > next.amount ? r2(rec - next.amount) : 0;
        }
        return next;
      }),
    });
  };
  const removePayLine = (i: number) => patch({ payLines: ui.payLines.filter((_, j) => j !== i) });

  // Auto-pay single-line amount tracks the grand total.
  useEffect(() => {
    const p = ui.payLines[0];
    if (!p || !p.auto || ui.payLines.length !== 1) return;
    const total = grandTotal(ui, world);
    if (!ui.cart.length) { patch({ payLines: [] }); return; }
    if (r2(p.amount) !== r2(total)) {
      patch({ payLines: [{ ...p, amount: total, changeGiven: p.method === 'Cash' && Number(p.cashReceived) > total ? r2(Number(p.cashReceived) - total) : 0 }] });
    }
  }, [ui.cart, ui.payLines, ui.billDiscount, ui.charges, world, patch, ui]);

  // Scanner / search Enter. Mirrors js/pos.js:106 posEnter.
  const scanRef = useRef<HTMLInputElement | null>(null);
  const posEnter = (raw: string) => {
    const v = raw.trim(); if (!v) return;
    const q = v.toLowerCase();
    const list = sellable.filter((p) => p.active !== false);
    const hit = list.find((p) => [p.barcode, p.sku].some((x) => String(x || '').toLowerCase() === q))
      || list.find((p) => !p.parentId && p.name.toLowerCase() === q);
    if (hit) { patch({ posQ: '' }); addToCart(hit.id); return; }
    const near = list.filter((p) => [p.name, p.barcode, p.sku, p.category].join(' ').toLowerCase().includes(q));
    if (near.length === 1) { patch({ posQ: '' }); addToCart(near[0]!.id); return; }
    toast(near.length ? `${near.length} products match. Tap the right one.` : 'No product matches.');
    scanRef.current?.select();
  };

  const [err, setErr] = useState('');

  async function finishSale() {
    if (ui.busy) return;
    if (remaining !== 0) { toast('The payments must add up to the bill.'); return; }
    for (const p of ui.payLines) {
      if (p.method === 'Cash' && Number(p.cashReceived) && Number(p.cashReceived) < p.amount) {
        toast('Cash received is less than the amount owed.'); return;
      }
    }
    patch({ busy: true });
    setErr('');
    const data = cartData(ui);
    try {
      type SaleResponse = { sale: { id: string; invoiceNo: string }; repeated?: boolean; warnings?: string[] };
      const r = await api<SaleResponse>('POST', '/sales', {
        key: ui.key,
        items: ui.cart.map(({ productId, qty, discount, modifiers, serials, batchId, staffId, orderItemId }) => ({ productId, qty, discount, modifiers, serials, batchId, staffId, orderItemId })),
        customerId: data.customerId,
        orderType: data.orderType,
        orderId: data.activeOrderId,
        appointmentId: data.appointmentId,
        prescriptionId: data.prescriptionId,
        billDiscount: data.billDiscount && Number(data.billDiscount.value) > 0
          ? { type: data.billDiscount.type === 'percent' ? 'percent' : 'value', value: Number(data.billDiscount.value) }
          : null,
        charges: Number(data.charges) || 0,
        expectedTotal: bill.total,
        payments: ui.payLines.filter((p) => p.amount > 0),
      });
      // Clear local state BEFORE navigating so the back button to /pos lands on
      // a blank cart, and rotate the key (used the one just posted).
      reset();
      toast(r.repeated ? `This sale was already saved as ${r.sale.invoiceNo}.` : `${r.sale.invoiceNo} saved.`);
      nav(`/invoices/${r.sale.id}`);
    } catch (e) {
      patch({ busy: false });
      if (e instanceof ApiFail) {
        setErr(e.message);
        // PRICE/STOCK conflict => the server detected a change. Keep the cart
        // (so the cashier doesn't retype) but make them hit Complete again.
        if (e.data && ['PRICE', 'STOCK'].includes(String(e.data.code))) {
          // The server sends the fresh bootstrap in the next refetch; the
          // cashier reviews and re-clicks. Nothing to do here but surface it.
        }
        toast(e.status === 0 ? "No answer from the server. Press Complete payment again: it can't be charged twice." : e.message);
      } else {
        toast('Something went wrong.');
        console.error(e);
      }
    }
  }

  const isOn = (m: string) => ui.payLines.some((p) => p.method === m);

  const [heldOpen, setHeldOpen] = useState(false);

  const holdSale = async (label: string) => {
    const data = cartData(ui);
    await api('POST', '/held', { label, data });
    reset();
    toast('Sale put on hold.');
  };
  const resumeHeld = async (id: string) => {
    if (ui.cart.length && !confirm('The current sale will be cleared. Hold it first if you need it. Continue?')) return;
    try {
      const r = await api<{ data: Partial<PosUiState> }>('DELETE', `/held/${id}`);
      patch({ ...r.data, payLines: [], busy: false });
    } catch (e) { toast(String((e as Error).message || 'Could not resume.')); }
    setHeldOpen(false);
  };
  const deleteHeld = async (id: string) => {
    if (!confirm('Delete this sale on hold?')) return;
    try { await api('DELETE', `/held/${id}`); toast('Sale on hold deleted.'); }
    catch (e) { toast(String((e as Error).message || 'Could not delete.')); }
  };

  const categories = useMemo(() => {
    const seen = new Map<string, number>();
    for (const p of sellable) {
      const c = (p.category || '').trim() || 'Uncategorized';
      seen.set(c, (seen.get(c) || 0) + 1);
    }
    return [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [sellable]);

  const [splitOpen, setSplitOpen] = useState(false);
  void splitOpen; // split-form modal lands with the credit-note / QR flows next

  return (
    <div className="pos-layout">
      <section className="pos-left">
        <div className="pos-tools">
          <SearchBox
            id="scan-input"
            placeholder="Search or scan a barcode"
            aria-label="Search or scan a barcode"
            value={ui.posQ}
            onChange={(v) => patch({ posQ: v })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); posEnter(ui.posQ); }
            }}
            inputRef={scanRef}
          />
          {heldOrders.length ? (
            <div className="menu" id="menu-held">
              <button className="btn outline" onClick={() => setHeldOpen((o) => !o)}>
                <Icon name="pause" />On hold ({heldOrders.length})
              </button>
              {heldOpen ? (
                <div className="menu-pop wide">
                  <div className="menu-title">Sales on hold</div>
                  {heldOrders.map((h) => (
                    <div key={h.id} className="held-row">
                      <span className="grow">
                        <b>{h.label}</b>
                        <small>{h.cart.length} item{h.cart.length === 1 ? '' : 's'} · {money(billOf({ cart: h.cart, customerId: h.customerId, billDiscount: h.billDiscount, charges: h.charges }, world).total)}</small>
                      </span>
                      <button className="btn sm primary" onClick={() => resumeHeld(h.id)}>Resume</button>
                      <button className="icon-btn sm danger" aria-label="Delete held sale" onClick={() => deleteHeld(h.id)}>
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="segmented icons">
            <button className={ui.posView === 'grid' ? 'on' : ''} aria-label="Grid view"
              onClick={() => ui.posView !== 'grid' && patch({ posView: 'grid' })}>
              <Icon name="grid" />
            </button>
            <button className={ui.posView === 'table' ? 'on' : ''} aria-label="List view"
              onClick={() => ui.posView !== 'table' && patch({ posView: 'table' })}>
              <Icon name="list" />
            </button>
          </div>
        </div>
        <PosChips cats={categories} all={sellable.length} active={ui.posCat} q={ui.posQ}
          onPick={(c) => patch({ posCat: c, posQ: '' })} />
        <div className="pos-products" id="pos-products-table">
          {ui.posView === 'grid'
            ? <PosProductsGrid list={sellable} q={ui.posQ} cat={ui.posCat} addToCart={addToCart} cart={ui.cart} />
            : <PosProductsTable list={sellable} q={ui.posQ} cat={ui.posCat} addToCart={addToCart} cart={ui.cart} />}
        </div>
      </section>
      <aside className="cart" id="pos-cart">
        <div className="cart-head">
          <h2>Current sale</h2>
          <span className="count">{count}</span>
          <span className="spacer" />
          <button className="btn sm ghost" disabled={!ui.cart.length} onClick={() => setModal({ kind: 'hold' })}>
            <Icon name="pause" size={16} />Hold
          </button>
          <button className="btn sm ghost danger" disabled={!ui.cart.length && !ui.payLines.length} onClick={cancelOrder}>
            <Icon name="trash" size={16} />Clear
          </button>
        </div>
        <div className="cart-who">
          <span className="who">
            <select id="pos-customer" aria-label="Customer" value={ui.customerId} onChange={(e) => patch({ customerId: e.target.value })}>
              <option value="">Walk-in customer</option>
              {customers.filter((c) => c.active !== false).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button className="icon-btn" title="Add a customer" aria-label="Add a customer"
              onClick={() => toast('Customer add lands with the people screen in Phase 6.')}>
              <Icon name="plus" size={16} />
            </button>
          </span>
          <select id="pos-type" aria-label="Order type" value={ui.orderType} onChange={(e) => patch({ orderType: e.target.value })}>
            {['Walk-in', 'Pre-order', 'Delivery'].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="cart-scroll">
          {ui.cart.length ? ui.cart.map((c, i) => {
            const x = priced(c, world);
            return (
              <div key={i} className="cart-line">
                <div className="cl-top">
                  <span className="grow">
                    <b>{x.name}</b>
                    <small>{money(x.price)} each</small>
                    {(() => {
                      const opts = [
                        ...(c.modifiers || []).map((m) => m.option),
                        ...(c.serials || []),
                        c.note,
                        x.promo && `${x.promo.name} −${x.promo.percent}%`,
                      ].filter(Boolean) as string[];
                      return opts.length ? <small>{opts.join(', ')}</small> : null;
                    })()}
                  </span>
                  <span className="mono strong">{money(r2(x.price * x.qty - x.discount))}</span>
                </div>
                <div className="cl-ctl">
                  <div className="stepper-qty">
                    <button aria-label="Decrease quantity" disabled={c.qty <= 1} onClick={() => stepCartQty(i, -1)}><Icon name="minus" size={16} /></button>
                    <input id={`cart-qty-${i}`} type="number" min={0} step="any" value={c.qty} aria-label="Quantity" onChange={(e) => setCartQty(i, e.target.value)} />
                    <button aria-label="Increase quantity" onClick={() => stepCartQty(i, 1)}><Icon name="plus" size={16} /></button>
                  </div>
                  <label className="line-disc">
                    Discount
                    <input id={`cart-disc-${i}`} type="number" min={0} step={0.01} value={c.discount || ''} placeholder="0"
                      disabled={!discOk} onChange={(e) => setCartDiscount(i, e.target.value)} />
                  </label>
                  <span className="spacer" />
                  {(groupsOf(x.p).length && !c.orderItemId) || x.p.tracking === 'serial' ? (
                    <button className="icon-btn sm" aria-label={`Options for ${x.name}`} title="Options"
                      onClick={() => openLineOptions(i)}>
                      <Icon name="edit" size={16} />
                    </button>
                  ) : null}
                  <button className="icon-btn sm danger" aria-label={`Remove ${x.name}`} title="Remove" onClick={() => removeCartLine(i)}>
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
            );
          }) : (
            <div className="cart-empty">
              <Icon name="purchases" size={28} />
              <b>No items yet</b>
              <span>Scan a barcode or tap a product to add it.</span>
            </div>
          )}
        </div>
        <div className="cart-foot">
          <div className="sumrows">
            <div><span>Subtotal</span><span className="mono">{money(bill.subtotal)}</span></div>
            {itemDisc ? <div><span>Item discounts</span><span className="mono">− {money(itemDisc)}</span></div> : null}
            {bill.adjust.tierAmt > 0 ? (
              <div className="goodc">
                <span>{bill.custType} pricing ({bill.adjust.tierPct}%)</span>
                <span className="mono">− {money(bill.adjust.tierAmt)}</span>
              </div>
            ) : null}
            <div className="editable">
              <span>Discount</span>
              <span className="adj">
                <span className="mono">{bill.adjust.manualAmt > 0 ? '− ' + money(bill.adjust.manualAmt) : ''}</span>
                <input id="bill-disc" aria-label="Bill discount" type="number" min={0} step={0.01}
                  value={ui.billDiscount.value || ''} placeholder="0" disabled={!discOk}
                  onChange={(e) => patch({ billDiscount: { ...ui.billDiscount, value: Number(e.target.value) || 0 } })} />
                <select id="bill-disc-type" aria-label="Discount type" disabled={!discOk}
                  value={ui.billDiscount.type}
                  onChange={(e) => patch({ billDiscount: { ...ui.billDiscount, type: e.target.value as 'percent' | 'value' } })}>
                  <option value="percent">%</option>
                  <option value="value">Nu.</option>
                </select>
              </span>
            </div>
            <div className="editable">
              <span>Extra charges</span>
              <span className="adj">
                <input id="bill-charges" aria-label="Extra charges" type="number" min={0} step={0.01}
                  value={ui.charges || ''} placeholder="0"
                  onChange={(e) => patch({ charges: Math.max(0, Number(e.target.value) || 0) })} />
              </span>
            </div>
            {settings?.gstRegistered !== false ? (
              <div><span>GST <small>on {money(bill.taxable)}</small></span><span className="mono">{money(bill.tax)}</span></div>
            ) : null}
          </div>
          <div className="grand">
            <span>Total</span>
            <span className="mono" id="pos-total">{money(bill.total)}</span>
          </div>
          <div className="pay-head">
            <span>Payment method</span>
            <button className="link-btn" disabled={!ui.cart.length} onClick={() => setSplitOpen(true)}>
              Split or add details
            </button>
          </div>
          <div className="pay-grid">
            {PAYMENT_METHODS.map((m) => (
              <button key={m} className={isOn(m) ? 'on' : ''} aria-pressed={isOn(m)} disabled={!ui.cart.length} onClick={() => quickPay(m)}>
                <Icon name={payIcon(m)} size={16} />
                <span>{m === 'Other wallet' ? 'Other' : m}</span>
              </button>
            ))}
          </div>
          {ui.payLines.length ? (
            <div className="pay-lines">
              {ui.payLines.map((p, i) => (
                <div key={i} className="pay-line">
                  <b>{p.method}</b>
                  <input id={`pay-amt-${i}`} className="mono" aria-label={`${p.method} amount`} type="number" min={0} step={0.01}
                    value={p.amount} onChange={(e) => setPayAmount(i, e.target.value)} />
                  {p.method === 'Cash' ? (
                    <input id={`pay-rec-${i}`} aria-label="Cash received" type="number" min={0} step={0.01} placeholder="Received"
                      value={p.cashReceived ?? ''} onChange={(e) => setPayField(i, 'cashReceived', e.target.value)} />
                  ) : (
                    <input id={`pay-ref-${i}`} aria-label="Transaction reference" type="text" maxLength={80}
                      placeholder={p.method === 'Bank' ? 'Journal no.' : 'Transaction ID'}
                      value={p.journalNo ?? ''} onChange={(e) => setPayField(i, 'journalNo', e.target.value)} />
                  )}
                  <button className="icon-btn sm" aria-label="Remove payment" onClick={() => removePayLine(i)}>
                    <Icon name="x" size={16} />
                  </button>
                  {p.method === 'Cash' ? (
                    <small id={`pay-change-${i}`}>
                      {!Number(p.cashReceived) ? 'Exact amount' :
                        Number(p.cashReceived) < p.amount
                          ? <span className="bad">Short by {money(r2(p.amount - Number(p.cashReceived)))}</span>
                          : <>Change <b className="mono">{money(p.changeGiven || 0)}</b></>}
                    </small>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          {ui.payLines.length && remaining !== 0 ? (
            <div className="balance">
              <span>{remaining > 0 ? 'Balance due' : 'Overpaid'}</span>
              <b className="mono">{money(Math.abs(remaining))}</b>
            </div>
          ) : null}
          {err ? <div className="alert-banner" role="alert">{err}</div> : null}
          <div className="cart-actions">
            <button className="btn primary lg grow" id="pos-finish"
              disabled={!(paid && !ui.busy)} onClick={finishSale}>
              {ui.busy ? 'Saving…' : !ui.cart.length || paid || ui.payLines.length ? 'Complete payment' : 'Choose payment'}
            </button>
          </div>
        </div>
      </aside>
      {modal?.kind === 'variant' ? (
        <VariantPicker parent={modal.parent} variants={childrenOf(modal.parent.id)}
          onPick={addToCart} onClose={() => setModal(null)} />
      ) : null}
      {modal?.kind === 'addons' ? (
        <AddonsPicker product={modal.product} groups={modal.groups} line={modal.line}
          onSave={(mods, note) => {
            if (modal.line && modal.lineIndex !== undefined) {
              patch({ cart: ui.cart.map((x, j) => j === modal.lineIndex ? { ...x, modifiers: mods, note } : x) });
            } else {
              pushLine(modal.product, { modifiers: mods, ...(note ? { note } : {}) });
            }
          }}
          onClose={() => setModal(null)} />
      ) : null}
      {modal?.kind === 'serials' ? (
        <SerialsPicker product={modal.product} line={modal.line}
          usedElsewhere={ui.cart.filter((_, j) => j !== modal.lineIndex).flatMap((c) => c.serials || [])}
          onSave={(serials) => {
            if (modal.line && modal.lineIndex !== undefined) {
              patch({ cart: ui.cart.map((x, j) => j === modal.lineIndex ? { ...x, serials, qty: serials.length } : x) });
            } else {
              pushLine(modal.product, { serials });
            }
          }}
          onClose={() => setModal(null)} />
      ) : null}
      {modal?.kind === 'hold' ? (
        <HoldPrompt
          defaultLabel={(() => {
            const c = customers.find((x) => x.id === ui.customerId);
            return c ? c.name : `Sale ${nowTime()}`;
          })()}
          onSubmit={holdSale}
          onClose={() => setModal(null)} />
      ) : null}
    </div>
  );
  // Expose employee for linting (used by permissions check earlier via can()).
  void employee;
}

interface PosChipsProps {
  cats: Array<[string, number]>;
  all: number;
  active: string;
  q: string;
  onPick: (cat: string) => void;
}
function PosChips({ cats, all, active, q, onPick }: PosChipsProps) {
  return (
    <div className="chips">
      <button className={!active && !q ? 'on' : ''} onClick={() => onPick('')}>
        {'All '}<small>{all}</small>
      </button>
      {cats.map(([name, count]) => (
        <button key={name} className={active === name && !q ? 'on' : ''} onClick={() => onPick(name)}>
          {name}{' '}<small>{count}</small>
        </button>
      ))}
    </div>
  );
}

interface PosListProps {
  list: Product[];
  q: string;
  cat: string;
  addToCart: (id: string) => void;
  cart: CartLine[];
}
// Port of js/api.js:87 isLow + the avail() helper from js/pos.js:123.
interface StockProduct { stock?: number; minStock?: number; untracked?: boolean | 0 | 1 }
const keepsStock = (p: StockProduct) => !p.untracked;
const isLowStock = (p: StockProduct) => keepsStock(p) && (p.stock ?? 0) <= Number(p.minStock || 0) && (Number(p.minStock) > 0 || (p.stock ?? 0) <= 0);
function availText(p: Product): JSX.Element | string {
  if (p.untracked) return 'Available';
  if ((p.stock ?? 0) <= 0) return <span className="bad">Out of stock</span>;
  if (isLowStock(p)) return <span className="warnc">{p.stock} left</span>;
  return `${p.stock} in stock`;
}

function filterShown(list: Product[], q: string, cat: string): Product[] {
  const query = q.trim().toLowerCase();
  const base = query
    ? list.filter((p) => [p.name, p.barcode, p.sku, p.category].join(' ').toLowerCase().includes(query))
    : list.filter((p) => !cat || ((p.category || '').trim() || 'Uncategorized') === cat);
  return base.slice(0, 300);
}

function PosProductsTable({ list, q, cat, addToCart, cart }: PosListProps) {
  const shown = filterShown(list, q, cat);
  const inCart: Record<string, number> = {};
  cart.forEach((c) => { inCart[c.productId] = r2((inCart[c.productId] || 0) + Number(c.qty)); });
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Product</th><th>Barcode</th><th>Availability</th><th className="num">Price</th><th /></tr>
        </thead>
        <tbody>
          {shown.length ? shown.map((p) => {
            const off = !p.untracked && (p.stock ?? 0) <= 0;
            const have = inCart[p.id];
            return (
              <tr key={p.id} className={off ? 'off' : 'clickable'} onClick={off ? undefined : () => addToCart(p.id)}>
                <td>
                  <div className="cell-main">
                    <Thumb name={p.name} image={p.image} cls="sm" />
                    <span><b>{p.name}</b></span>
                  </div>
                </td>
                <td className="mono dim">{p.barcode || ''}</td>
                <td>{availText(p)}</td>
                <td className="mono num strong">{money(p.sellPrice)}</td>
                <td className="num">
                  <button className="btn sm outline" disabled={off}
                    onClick={(e) => { e.stopPropagation(); addToCart(p.id); }}>
                    {p.hasVariants ? 'Choose' : have ? `Add (${have})` : 'Add'}
                  </button>
                </td>
              </tr>
            );
          }) : (
            <tr><td colSpan={5} className="empty-state">{q ? 'No products match your search.' : 'Nothing to sell yet.'}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function PosProductsGrid({ list, q, cat, addToCart, cart }: PosListProps) {
  const shown = filterShown(list, q, cat);
  const inCart: Record<string, number> = {};
  cart.forEach((c) => { inCart[c.productId] = r2((inCart[c.productId] || 0) + Number(c.qty)); });
  return (
    <div className="tile-grid pos">
      {shown.map((p) => {
        const off = !p.untracked && (p.stock ?? 0) <= 0;
        const have = inCart[p.id];
        return (
          <button key={p.id} className={`item-tile${have ? ' in-cart' : ''}`} disabled={off} onClick={() => addToCart(p.id)}>
            <div className="thumb">
              {p.image ? <img src={p.image} alt="" /> : initials(p.name)}
              {have ? <span className="qty-badge">{have}</span> : null}
            </div>
            <div className="tile-body">
              <div className="nm">{p.name}</div>
              <div className="pr mono">{money(p.sellPrice)}</div>
              <small>{availText(p)}</small>
            </div>
          </button>
        );
      })}
    </div>
  );
}
