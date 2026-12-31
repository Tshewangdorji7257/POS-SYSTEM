// Point of Sale screen. Ports js/pos.js:SCREENS.pos (131-162). Scope for 4b:
// cart + per-line qty/discount, bill discount + extra charges, split payments,
// change calc, scanner Enter path, idempotency key + expectedTotal conflict,
// finishSale -> receipt. Modifier/variant/serial pickers, holds and kitchen
// orders land in 4c. DOM mirrors the vanilla page class-for-class so style.css
// applies unchanged.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Icon } from '../../../components/Icon';
import { SearchBox } from '../../../components/SearchBox';
import { Thumb } from '../../../components/Thumb';
import { api, ApiFail } from '../../api';
import { isHardware } from '../../nav';
import { useInvalidateTenant } from '../../tenant';
import { Catalog } from '../../shared';
import { money } from '../../currency';
import { initials } from '../../format';
import { dayFrom, todayISO, nowTime } from '../../time';
import { can } from '../../permissions';
import { useUiStore } from '../../../store/ui';
import type { BootstrapPayload } from '../../tenant';
import type { CartLine, ModifierGroup, PaymentLine, PosUiState, PosWorld, PriceLevel, Product } from './pricing';
import { billOf, cartData, grandTotal, payDue, priced, unitsOf, worldOf } from './pricing';
import { SplitModal } from './saleModals';
import { CustomerModal } from '../people/Customers';
import { usePosStore } from './store';
import { AddonsPicker, HoldPrompt, SerialsPicker, VariantPicker } from './modals';

interface HeldOrder { id: string; label: string; cart: CartLine[]; customerId: string; orderType: string; billDiscount?: PosUiState['billDiscount']; charges?: number; priceLevel?: PriceLevel }

const PAYMENT_METHODS = ['Cash', 'Card', ...Catalog.PAYMENTS.wallets, 'Bank', 'Credit'];

const r2 = (n: number) => Math.round(Number((Number(n) * 100).toPrecision(12))) / 100;
const payIcon = (m: string) =>
  m === 'Cash' ? 'cash' : m === 'Card' ? 'payments' : m === 'Bank' ? 'bank' : m === 'Credit' ? 'customers' : 'phone';
const sameLine = (c: CartLine, id: string, unitId = '') =>
  c.productId === id && (c.unitId || '') === unitId && !c.orderItemId && !(c.serials || []).length && !c.note && !c.batchId && !c.staffId && !(c.modifiers || []).length;

type ModalState =
  | { kind: 'variant'; parent: Product }
  | { kind: 'addons'; product: Product; groups: ModifierGroup[]; line?: CartLine; lineIndex?: number }
  | { kind: 'serials'; product: Product; line?: CartLine; lineIndex?: number }
  | { kind: 'hold' } | { kind: 'split' } | { kind: 'customer' };

export function Pos() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const toast = useUiStore((s) => s.showToast);
  const nav = useNavigate();
  const refresh = useInvalidateTenant();
  const hardware = isHardware(tenant);
  const ui = usePosStore((s) => s.ui);
  const patch = usePosStore((s) => s.patch);
  const reset = usePosStore((s) => s.reset);
  const stashDraft = usePosStore((s) => s.stashDraft);
  const restoreDraft = usePosStore((s) => s.restoreDraft);
  const [modal, setModal] = useState<ModalState | null>(null);

  // Restore a persisted draft on mount; stash the live cart when leaving POS.
  // Mirrors js/ui.js:13-14 but with the draft persisted in localStorage so a
  // page reload doesn't lose a half-built sale.
  useEffect(() => {
    restoreDraft();
    // A draft can outlive a product, or the account it was made in.
    const cart = usePosStore.getState().ui.cart, known = cart.filter((c) => tenant.products.some((p) => (p as Product).id === c.productId));
    if (known.length !== cart.length) patch({ cart: known, payLines: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreDraft]);
  useEffect(() => () => stashDraft(), [stashDraft]);

  // beforeunload warn when unsaved sale sits in the cart (js/start.js:22).
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (ui.cart.length || ui.payLines.length) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [ui.cart.length, ui.payLines.length]);

  const world: PosWorld = useMemo(() => worldOf(tenant), [tenant]);
  const { products, modifierGroups, customers } = world;
  const heldOrders = (tenant.heldOrders as unknown as HeldOrder[]) || [];
  const settings = world.settings;

  const sellable = products.filter((p) => p.active && !p.parentId && (p as unknown as { sellable?: boolean }).sellable !== false);
  const childrenOf = useCallback((id: string) => products.filter((p) => p.parentId === id), [products]);
  const groupsOf = useCallback((p: Product) => (p.modifierGroups || [])
    .map((id) => modifierGroups.find((g) => g.id === id))
    .filter((g): g is ModifierGroup => !!g && g.active !== false), [modifierGroups]);
  const bill = billOf(ui, world);
  const remaining = payDue(ui, world);
  const count = r2(ui.cart.reduce((s, c) => s + (Number(c.qty) || 0), 0));
  const itemDisc = r2(ui.cart.reduce((s, c) => s + priced(c, world, ui.priceLevel).discount, 0));
  const discOk = can(tenant, 'discount');
  const paid = ui.cart.length > 0 && remaining === 0 && (ui.payLines.length > 0 || bill.total === 0);

  const pushLine = useCallback((p: Product, more: Partial<CartLine> = {}) => {
    const cart = usePosStore.getState().ui.cart;
    const old = !more.serials && !more.staffId && !more.modifiers?.length ? cart.find((c) => sameLine(c, p.id, more.unitId)) : undefined;
    const next = old
      ? cart.map((c) => (c === old ? { ...c, qty: r2(Number(c.qty) + 1) } : c))
      : [...cart, { productId: p.id, qty: more.serials ? more.serials.length : 1, discount: 0, modifiers: [], ...more } satisfies CartLine];
    patch({ cart: next });
  }, [patch]);

  const addToCart = useCallback((id: string, unitId?: string) => {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    if (p.hasVariants) { setModal({ kind: 'variant', parent: p }); return; }
    if (!p.untracked && (p.stock ?? 0) <= 0) { toast(`${p.name} is out of stock.`); return; }
    if (p.tracking === 'serial') { setModal({ kind: 'serials', product: p }); return; }
    const gs = groupsOf(p);
    if (gs.length) { setModal({ kind: 'addons', product: p, groups: gs }); return; }
    pushLine(p, unitId ? { unitId } : {});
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
    const decimals = Catalog.isDecimalUnit(priced(c, world).unit);
    let q = Number(v);
    q = decimals ? Math.round(q * 1000) / 1000 : Math.round(q);
    if (!(q > 0)) return;
    patch({ cart: ui.cart.map((x, j) => (j === i ? { ...x, qty: q } : x)) });
  };
  const stepCartQty = (i: number, d: number) => {
    const c = ui.cart[i]; if (!c) return;
    setCartQty(i, String(Math.max(d < 0 ? Math.min(1, c.qty) : 0, Number(c.qty) + d)));
  };
  const setCartDiscount = (i: number, v: string) => {
    if (!discOk) { toast("You don't have permission to give discounts."); return; }
    const c = ui.cart[i]; if (!c) return;
    const x = priced(c, world, ui.priceLevel);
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
    if (method === 'Credit' && hardware && !ui.dueDate) patch({ dueDate: dayFrom(todayISO(), 30) });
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
    // A barcode printed on a box, roll or bundle sells that unit.
    for (const p of products) {
      const u = p.active && (p.units || []).find((x) => String(x.barcode || '').toLowerCase() === q);
      if (u) { patch({ posQ: '' }); addToCart(p.id, u.id); return; }
    }
    const near = list.filter((p) => [p.name, p.barcode, p.sku, p.category, p.brand].join(' ').toLowerCase().includes(q));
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
        items: ui.cart.map(({ productId, unitId, qty, discount, modifiers, serials, batchId, staffId, orderItemId }) => ({ productId, unitId, qty, discount, modifiers, serials, batchId, staffId, orderItemId })),
        priceLevel: data.priceLevel,
        dueDate: ui.payLines.some((p) => p.method === 'Credit' && p.amount > 0) ? data.dueDate || null : null,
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
      refresh(); // stock and balances have changed
      toast(r.repeated ? `This sale was already saved as ${r.sale.invoiceNo}.` : `${r.sale.invoiceNo} saved.${(r.warnings || []).length ? ' ' + r.warnings!.join(' ') : ''}`);
      nav(`/invoices/${r.sale.id}`);
    } catch (e) {
      patch({ busy: false });
      if (e instanceof ApiFail) {
        setErr(e.message);
        // PRICE/STOCK conflict => the server detected a change. Keep the cart
        // (so the cashier doesn't retype) but make them hit Complete again.
        if (e.data && ['PRICE', 'STOCK'].includes(String(e.data.code))) {
          refresh();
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
    refresh();
    toast('Sale put on hold.');
  };
  const resumeHeld = async (id: string) => {
    if (ui.cart.length && !confirm('The current sale will be cleared. Hold it first if you need it. Continue?')) return;
    try {
      const r = await api<{ data: Partial<PosUiState> }>('DELETE', `/held/${id}`);
      patch({ priceLevel: 'retail', dueDate: '', ...r.data, payLines: [], busy: false });
      refresh();
    } catch (e) { toast(String((e as Error).message || 'Could not resume.')); }
    setHeldOpen(false);
  };
  const deleteHeld = async (id: string) => {
    if (!confirm('Delete this sale on hold?')) return;
    try { await api('DELETE', `/held/${id}`); toast('Sale on hold deleted.'); refresh(); }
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

  // Hardware stores choose a group first, then a category in it. "group:X" means the whole group.
  const catOf = (name?: string) => tenant.categories.find((c) => c.name.toLowerCase() === (name || '').trim().toLowerCase());
  const iconOf = (p: Product) => (hardware ? catOf(p.category)?.icon || 'products' : '');
  const groupOf = (name: string) => catOf(name)?.groupName || 'Other';
  const groups = hardware ? [...new Set([...tenant.categories.map((c) => c.groupName), 'Other'])].map((g) => ({ g, icon: tenant.categories.find((c) => c.groupName === g)?.icon || 'products', cats: categories.filter(([c]) => groupOf(c) === g) })).filter((x) => x.cats.length) : [];
  const group = ui.posCat.startsWith('group:') ? ui.posCat.slice(6) : ui.posCat ? groupOf(ui.posCat) : '';
  const listed = ui.posCat.startsWith('group:') ? sellable.filter((p) => groupOf(p.category || '') === group) : sellable;
  const shownCat = ui.posCat.startsWith('group:') ? '' : ui.posCat;
  // More of a product in the cart than there is in stock, in the product's own unit
  const inCartBase = (id: string) => ui.cart.reduce((s, c) => (c.productId === id ? s + Number(c.qty) * priced(c, world).factor : s), 0);
  const pickCustomer = (id: string, type = customers.find((c) => c.id === id)?.type) => patch({ customerId: id, ...(hardware ? { priceLevel: type === 'Wholesale Customer' ? 'wholesale' : 'retail' } : {}) });
  const onCredit = ui.payLines.some((p) => p.method === 'Credit');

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
            <div className={`menu${heldOpen ? ' open' : ''}`} id="menu-held">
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
                        <small>{h.cart.length} item{h.cart.length === 1 ? '' : 's'} · {money(billOf({ cart: h.cart, customerId: h.customerId, billDiscount: h.billDiscount, charges: h.charges, priceLevel: h.priceLevel }, world).total)}</small>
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
        {hardware ? (
          <>
            <div className="chips groups">
              <button className={!ui.posCat && !ui.posQ ? 'on' : ''} onClick={() => patch({ posCat: '', posQ: '' })}><Icon name="grid" size={16} />All <small>{sellable.length}</small></button>
              {groups.map((x) => (
                <button key={x.g} className={group === x.g && !ui.posQ ? 'on' : ''} onClick={() => patch({ posCat: 'group:' + x.g, posQ: '' })}>
                  <Icon name={x.icon} size={16} />{x.g} <small>{x.cats.reduce((s, c) => s + c[1], 0)}</small>
                </button>
              ))}
            </div>
            {group ? <PosChips cats={groups.find((x) => x.g === group)?.cats || []} all={(groups.find((x) => x.g === group)?.cats || []).reduce((s, c) => s + c[1], 0)} active={shownCat} q={ui.posQ}
              onPick={(c) => patch({ posCat: c || 'group:' + group, posQ: '' })} /> : null}
          </>
        ) : <PosChips cats={categories} all={sellable.length} active={ui.posCat} q={ui.posQ}
          onPick={(c) => patch({ posCat: c, posQ: '' })} />}
        <div className="pos-products" id="pos-products-table">
          {ui.posView === 'grid'
            ? <PosProductsGrid iconOf={iconOf} level={ui.priceLevel} world={world} list={ui.posQ ? sellable : listed} q={ui.posQ} cat={shownCat} addToCart={addToCart} cart={ui.cart} />
            : <PosProductsTable iconOf={iconOf} level={ui.priceLevel} world={world} list={ui.posQ ? sellable : listed} q={ui.posQ} cat={shownCat} addToCart={addToCart} cart={ui.cart} />}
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
            <select id="pos-customer" aria-label="Customer" value={ui.customerId} onChange={(e) => pickCustomer(e.target.value)}>
              <option value="">Walk-in customer</option>
              {customers.filter((c) => c.active !== false).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button className="icon-btn" title="Add a customer" aria-label="Add a customer"
              onClick={() => setModal({ kind: 'customer' })}>
              <Icon name="plus" size={16} />
            </button>
          </span>
          <select id="pos-type" aria-label="Order type" value={ui.orderType} onChange={(e) => patch({ orderType: e.target.value })}>
            {['Walk-in', 'Pre-order', 'Delivery'].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {hardware ? (
            <div className="segmented level" role="group" aria-label="Prices">
              {(['retail', 'wholesale'] as const).map((l) => (
                <button key={l} className={ui.priceLevel === l ? 'on' : ''} aria-pressed={ui.priceLevel === l}
                  disabled={l === 'wholesale' && !discOk && customers.find((c) => c.id === ui.customerId)?.type !== 'Wholesale Customer'}
                  onClick={() => patch({ priceLevel: l })}>{l === 'retail' ? 'Retail' : 'Wholesale'}</button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="cart-scroll">
          {ui.cart.length ? ui.cart.map((c, i) => {
            const x = priced(c, world, ui.priceLevel);
            const units = unitsOf(x.p), short = !x.p.untracked && !c.orderItemId && inCartBase(c.productId) > (x.p.stock ?? 0) + 1e-9;
            return (
              <div key={i} className="cart-line">
                <div className="cl-top">
                  <span className="grow">
                    <b>{x.name}</b>
                    <small>{money(x.price)} {hardware ? `per ${Catalog.unitName(x.unit)}` : 'each'}{x.factor !== 1 ? ` · ${Math.round(x.qty * x.factor * 1000) / 1000} ${Catalog.unitName(x.p.unit || '')}` : ''}</small>
                    {short ? <small className="bad">Only {x.p.stock ?? 0} {Catalog.unitName(x.p.unit || '')} in stock</small> : null}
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
                    <QtyInput id={`cart-qty-${i}`} value={c.qty} onCommit={(v) => setCartQty(i, v)} />
                    <button aria-label="Increase quantity" onClick={() => stepCartQty(i, 1)}><Icon name="plus" size={16} /></button>
                  </div>
                  {units.length > 1 && !c.orderItemId ? (
                    <select className="unit-pick" aria-label={`Unit of ${x.name}`} value={c.unitId || ''}
                      onChange={(e) => patch({ cart: ui.cart.map((y, j) => (j === i ? { ...y, unitId: e.target.value || undefined, qty: Catalog.isDecimalUnit(units.find((u) => u.id === e.target.value)?.unit || '') ? y.qty : Math.max(1, Math.round(y.qty)), discount: 0 } : y)) })}>
                      {units.map((u) => <option key={u.id} value={u.id}>{Catalog.unitName(u.unit)}</option>)}
                    </select>
                  ) : null}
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
            <button className="link-btn" disabled={!ui.cart.length} onClick={() => setModal({ kind: 'split' })}>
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
                  ) : p.method === 'Credit' ? null : (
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
          {onCredit && hardware ? (
            <label className="pay-line due"><b>Due on</b><input id="pos-due" type="date" min={todayISO()} value={ui.dueDate} onChange={(e) => patch({ dueDate: e.target.value })} /></label>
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
      {modal?.kind === 'split' ? (
        <SplitModal lines={ui.payLines.map((p) => ({ ...p, auto: false }))} total={bill.total} hasCustomer={!!ui.customerId}
          onSave={(l) => patch({ payLines: l, ...(hardware && !ui.dueDate && l.some((p) => p.method === 'Credit') ? { dueDate: dayFrom(todayISO(), 30) } : {}) })} onClose={() => setModal(null)} />
      ) : null}
      {modal?.kind === 'customer' ? (
        <CustomerModal tenant={tenant} customer={null} onSaved={(id, type) => pickCustomer(id, type)} onClose={() => setModal(null)} />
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
}

// Keeps what is being typed ("12.") while the cart follows along.
function QtyInput({ id, value, onCommit }: { id: string; value: number; onCommit: (v: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input id={id} type="number" min={0} step="any" aria-label="Quantity" value={text ?? value}
      onChange={(e) => { setText(e.target.value); if (Number(e.target.value) > 0) onCommit(e.target.value); }}
      onBlur={() => setText(null)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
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
  iconOf: (p: Product) => string; // category icon, for hardware stores
  level: PriceLevel;
  world: PosWorld;
}
const priceOf = (p: Product, x: Pick<PosListProps, 'world' | 'level'>) => priced({ productId: p.id, qty: 1, discount: 0 }, x.world, x.level).price;
// Port of js/api.js:87 isLow + the avail() helper from js/pos.js:123.
interface StockProduct { stock?: number; minStock?: number; untracked?: boolean | 0 | 1 }
const keepsStock = (p: StockProduct) => !p.untracked;
const isLowStock = (p: StockProduct) => keepsStock(p) && (p.stock ?? 0) <= Number(p.minStock || 0) && (Number(p.minStock) > 0 || (p.stock ?? 0) <= 0);
function availText(p: Product): JSX.Element | string {
  if (p.untracked) return 'Available';
  if ((p.stock ?? 0) <= 0) return <span className="bad">Out of stock</span>;
  const unit = p.unit && p.unit !== 'pc' ? ' ' + Catalog.unitName(p.unit) : '';
  if (isLowStock(p)) return <span className="warnc">{p.stock}{unit} left</span>;
  return `${p.stock}${unit} in stock`;
}

function filterShown(list: Product[], q: string, cat: string): Product[] {
  const query = q.trim().toLowerCase();
  const base = query
    ? list.filter((p) => [p.name, p.barcode, p.sku, p.category, p.brand].join(' ').toLowerCase().includes(query))
    : list.filter((p) => !cat || ((p.category || '').trim() || 'Uncategorized') === cat);
  return base.slice(0, 300);
}

function PosProductsTable({ list, q, cat, addToCart, cart, iconOf, level, world }: PosListProps) {
  const shown = filterShown(list, q, cat);
  const inCart: Record<string, number> = {};
  cart.forEach((c) => { inCart[c.productId] = r2((inCart[c.productId] || 0) + Number(c.qty) * priced(c, world).factor); });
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
                    <Thumb name={p.name} image={p.image} cls="sm" icon={iconOf(p) || undefined} />
                    <span><b>{p.name}</b>{iconOf(p) && (p.units || []).length ? <small>Also by the {p.units!.map((u) => Catalog.unitName(u.unit)).join(', ')}</small> : null}</span>
                  </div>
                </td>
                <td className="mono dim">{p.barcode || ''}</td>
                <td>{availText(p)}</td>
                <td className="mono num strong">{money(priceOf(p, { world, level }))}{iconOf(p) ? <small className="dim" style={{ display: 'block' }}>per {Catalog.unitName(p.unit || '')}</small> : null}</td>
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

function PosProductsGrid({ list, q, cat, addToCart, cart, iconOf, level, world }: PosListProps) {
  const shown = filterShown(list, q, cat);
  const inCart: Record<string, number> = {};
  cart.forEach((c) => { inCart[c.productId] = r2((inCart[c.productId] || 0) + Number(c.qty) * priced(c, world).factor); });
  return (
    <div className="tile-grid pos">
      {shown.map((p) => {
        const off = !p.untracked && (p.stock ?? 0) <= 0;
        const have = inCart[p.id];
        return (
          <button key={p.id} className={`item-tile${have ? ' in-cart' : ''}`} disabled={off} onClick={() => addToCart(p.id)}>
            <div className="thumb">
              {p.image ? <img src={p.image} alt="" /> : iconOf(p) ? <Icon name={iconOf(p)} size={30} /> : initials(p.name)}
              {have ? <span className="qty-badge">{have}</span> : null}
            </div>
            <div className="tile-body">
              <div className="nm">{p.name}</div>
              <div className="pr mono">{money(priceOf(p, { world, level }))}{iconOf(p) ? <small> / {Catalog.unitName(p.unit || '')}</small> : null}</div>
              <small>{availText(p)}</small>
            </div>
          </button>
        );
      })}
    </div>
  );
}
