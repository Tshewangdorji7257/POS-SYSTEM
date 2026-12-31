// Ports js/stock.js:openProductModal / productFields (29-63). Covers add + edit
// for the full field set: kind, variants-on-create (opt1/val1/opt2/val2/vstock),
// pack-of (packProductId + packQty), tracking (qty / batch / serial / none),
// opening stock (serials textarea, qty, batch number + expiry), image upload.
// Variant creation hands off to the Variants matrix (5c-ii companion) once
// the parent is saved — same flow as vanilla's openProductModal → openVariants.

import { FormEvent, useMemo, useRef, useState } from 'react';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { useUiStore } from '../../../store/ui';
import { api, ApiFail } from '../../api';
import { useInvalidateTenant } from '../../tenant';
import { can, sees } from '../../permissions';
import type { BootstrapPayload } from '../../tenant';
import type { SessionEmployee } from '../../permissions';
import { Catalog } from '../../shared';
import { isHardware } from '../../nav';
import { UnitsEditor, type UnitRow } from './UnitsEditor';
import type { StockProduct } from './helpers';
import { nounOf } from './helpers';

const OTHER_UNITS = ['pc', 'kg', 'g', 'l', 'ml', 'plate', 'box', 'pack', 'dozen', 'm', 'pair', 'strip', 'bottle', 'hour', 'session'];
const TRACK: Array<[string, string]> = [
  ['qty', 'Count the quantity'],
  ['batch', 'By batch and expiry date'],
  ['serial', 'By serial number / IMEI'],
  ['none', 'Don’t count stock'],
];

interface TaxRate { id: string; name: string; rate: number; mode: 'inclusive' | 'exclusive'; active: boolean | 0 | 1; isDefault?: boolean | 0 | 1 }
interface Supplier { id: string; name: string; active?: boolean | 0 | 1 }

export interface ProductModalProps {
  product: StockProduct | null;
  tenant: BootstrapPayload;
  employee: SessionEmployee | null;
  onClose: () => void;
  onOpenVariants?: (childlessParentId: string) => void;
}

export function ProductModal({ product, tenant, employee, onClose, onOpenVariants }: ProductModalProps) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const fileRef = useRef<HTMLInputElement>(null);

  const type = (tenant.business as unknown as { type: string }).type;
  const serviceByDefault = ['Salon', 'Clinic', 'Hotel'].includes(type);
  const old = product;
  const costVisible = can(tenant, 'editProducts') || ['inventory', 'purchases', 'finance'].some((s) => sees(tenant, employee, s));
  const trackPreset = (old?.tracking as string) || ({ Pharmacy: 'batch', Clinic: 'batch', Electronics: 'serial', Restaurant: 'none' } as Record<string, string>)[type] || 'qty';
  const canAdjust = can(tenant, 'adjustStock');
  const hasSerialsModule = tenant.modules.includes('serials');

  const taxes = (tenant.taxrates as unknown as TaxRate[]).filter((t) => t.active);
  const suppliers = (tenant.suppliers as unknown as Supplier[]).filter((s) => s.active !== false);
  const allProducts = (tenant.products as unknown as StockProduct[]) || [];
  const cats = useMemo(() => [...new Set(allProducts.map((p) => p.category).filter(Boolean))] as string[], [allProducts]);

  const [kind, setKind] = useState<string>(old?.kind || (serviceByDefault ? 'service' : 'product'));
  const [name, setName] = useState(old?.name || '');
  const [category, setCategory] = useState(old?.category || '');
  const [purchasePrice, setPurchasePrice] = useState<string>(old?.purchasePrice != null ? String(old.purchasePrice) : '');
  const [sellPrice, setSellPrice] = useState<string>(old?.sellPrice != null ? String(old.sellPrice) : '');
  const [taxId, setTaxId] = useState<string>(old?.taxId || '');
  const [unit, setUnit] = useState<string>(old?.unit || ({ Restaurant: 'plate', Salon: 'session' } as Record<string, string>)[type] || 'pc');
  const hardware = isHardware(tenant);
  const unitCodes = hardware ? Catalog.HARDWARE_UNITS : OTHER_UNITS;
  const [description, setDescription] = useState(old?.description || '');
  const [wholesalePrice, setWholesalePrice] = useState<string>(old?.wholesalePrice != null ? String(old.wholesalePrice) : '');
  const [units, setUnits] = useState<UnitRow[]>(() => (old?.units || []).map((u) => ({ unit: u.unit, factor: String(u.factor), sellPrice: u.sellPrice == null ? '' : String(u.sellPrice), wholesalePrice: u.wholesalePrice == null ? '' : String(u.wholesalePrice), barcode: u.barcode || '' })));
  const [brand, setBrand] = useState(old?.brand || '');
  const [genericName, setGenericName] = useState(old?.genericName || '');
  const [minStock, setMinStock] = useState<string>(old?.minStock != null ? String(old.minStock) : '');
  const [supplierId, setSupplierId] = useState<string>(old?.supplierId || '');
  const [barcode, setBarcode] = useState(old?.barcode || '');
  const [sku, setSku] = useState(old?.sku || '');
  const [hidden, setHidden] = useState<boolean>(old?.sellable === false);
  const [tracking, setTracking] = useState<string>(trackPreset);
  const [image, setImage] = useState<string>(old?.image || '');

  // Create-only branches
  const [wantsVariants, setWantsVariants] = useState<boolean>(!old && type === 'Clothing');
  const [opt1, setOpt1] = useState('Size');
  const [val1, setVal1] = useState('');
  const [opt2, setOpt2] = useState('Colour');
  const [val2, setVal2] = useState('');
  const [vstock, setVstock] = useState<string>('');
  const [isPack, setIsPack] = useState<boolean>(!!old?.packProductId);
  const [packProductId, setPackProductId] = useState<string>(old?.packProductId || '');
  const [packQty, setPackQty] = useState<string>(old?.packQty != null ? String(old.packQty) : '1');
  const [openSerials, setOpenSerials] = useState('');
  const [openQty, setOpenQty] = useState<string>('');
  const [openBatchNo, setOpenBatchNo] = useState('');
  const [openExpiry, setOpenExpiry] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const svc = kind === 'service';
  const child = !!old?.parentId;
  const parentLike = !svc && !child;
  const packCandidates = useMemo(
    () => allProducts.filter((p) => !p.packProductId && p.tracking !== 'serial' && p.kind !== 'service' && (!old || p.id !== old.id)),
    [allProducts, old],
  );
  const showTrack = parentLike && !isPack && !(old && (old.recipe || []).length) && !wantsVariants;
  const showMinStock = parentLike && !isPack && tracking !== 'none';
  const showOpening = !old && parentLike && !isPack && !wantsVariants && tracking !== 'none' && canAdjust;
  const showUnits = hardware && !svc && !isPack && !wantsVariants && !old?.hasVariants && tracking !== 'serial';
  const showWarranty = !svc && !child && (tracking === 'serial' || hasSerialsModule);
  const [warrantyMonths, setWarrantyMonths] = useState<string>(old?.warrantyMonths != null ? String(old.warrantyMonths) : '');

  function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => { setImage(String(reader.result || '')); };
    reader.readAsDataURL(f);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const body: Record<string, unknown> = {
      kind, name, category,
      sellPrice: Number(sellPrice) || 0,
      taxId: taxId || null,
      unit, barcode, sku,
      sellable: !hidden,
      image,
    };
    if (hardware) { body.description = description; body.wholesalePrice = wholesalePrice === '' ? null : Number(wholesalePrice); body.units = showUnits ? units : []; }
    if (costVisible) body.purchasePrice = Number(purchasePrice) || 0;
    if (parentLike) {
      body.brand = brand;
      body.genericName = genericName;
      body.tracking = tracking;
      body.minStock = minStock === '' ? null : Number(minStock);
      body.supplierId = supplierId || null;
    } else if (child) {
      body.minStock = minStock === '' ? null : Number(minStock);
    }
    if (showWarranty) body.warrantyMonths = warrantyMonths === '' ? null : Number(warrantyMonths);

    if (isPack && parentLike) {
      body.packProductId = packProductId || null;
      body.packQty = Number(packQty) || 1;
    } else {
      body.packProductId = null;
      body.packQty = null;
    }

    // Variants on create — same opt1/val1/opt2/val2 shape the server expects.
    if (!old && wantsVariants && parentLike) {
      const a = val1.split(',').map((x) => x.trim()).filter(Boolean);
      const c = val2.split(',').map((x) => x.trim()).filter(Boolean);
      if (c.length && !opt2) { setError('Name the second option.'); setBusy(false); return; }
      if (opt1 === opt2) { setError('Give the two options different names.'); setBusy(false); return; }
      const matrix = a.flatMap((x) => (c.length ? c : [null]).map((y) => ({
        attrs: { [opt1]: x, ...(y ? { [opt2]: y } : {}) },
        stock: vstock === '' ? undefined : Number(vstock),
      })));
      if (!matrix.length) { setError('Enter at least one choice.'); setBusy(false); return; }
      body.variants = matrix;
      body.barcode = '';
    } else {
      body.variants = [];
    }

    // Opening stock on create for non-variant, non-pack qty/batch/serial products.
    if (showOpening) {
      if (tracking === 'serial') {
        const list = openSerials.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        body.serials = list;
        body.stock = list.length;
      } else {
        if (openQty !== '') body.stock = Number(openQty);
        if (tracking === 'batch') { body.batchNo = openBatchNo; body.expiryDate = openExpiry; }
      }
    }

    try {
      const saved = await api<{ id: string }>(old ? 'PUT' : 'POST', old ? `/products/${old.id}` : '/products', body);
      invalidate();
      toast(old ? 'Changes saved.' : `${name} added.`);
      onClose();
      if (!old && wantsVariants && saved?.id && onOpenVariants) {
        // Mirror vanilla: closeModal(); openVariants(r.id) — the caller places the modal.
        onOpenVariants(saved.id);
      }
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const title = old ? `Edit ${old.name}` : `Add ${nounOf(type)}`;

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="product-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title={title} wide onClose={onClose} footer={footer} error={error}>
      <form id="product-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          {!old ? (
            <Field label="This is a" htmlFor="pm-kind" full>
              <select id="pm-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="product">Product (something you hand over)</option>
                <option value="service">Service (work or time)</option>
              </select>
            </Field>
          ) : null}
          <Field label="Name" htmlFor="pm-name">
            <input id="pm-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={`Category${cats.length ? '' : ' (e.g. Drinks)'}`} htmlFor="pm-cat" optional>
            {tenant.categories.length ? (
              <select id="pm-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">None</option>
                {category && !tenant.categories.some((c) => c.name === category) ? <option value={category}>{category}</option> : null}
                {[...new Set(tenant.categories.map((c) => c.groupName))].map((g) => (
                  <optgroup key={g} label={g}>{tenant.categories.filter((c) => c.groupName === g).map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</optgroup>
                ))}
              </select>
            ) : <><input id="pm-cat" list="pm-cats" placeholder={cats.slice(0, 3).join(', ')} value={category} onChange={(e) => setCategory(e.target.value)} />
            <datalist id="pm-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist></>}
          </Field>
          {costVisible ? (
            <Field label={svc ? 'Cost to you' : 'Purchase price'} htmlFor="pm-pp" optional>
              <input id="pm-pp" type="number" step="0.01" value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} />
            </Field>
          ) : null}
          <Field label="Selling price" htmlFor="pm-sp">
            <input id="pm-sp" type="number" step="0.01" required value={sellPrice} onChange={(e) => setSellPrice(e.target.value)} />
          </Field>
          {hardware ? (
            <Field label={`Wholesale price${svc ? '' : ` per ${Catalog.unitName(unit)}`}`} htmlFor="pm-wp" hint="Blank: wholesale customers pay the retail price" optional>
              <input id="pm-wp" type="number" min={0} step="0.01" value={wholesalePrice} onChange={(e) => setWholesalePrice(e.target.value)} />
            </Field>
          ) : null}
          <Field label="GST" htmlFor="pm-tax">
            <select id="pm-tax" value={taxId} onChange={(e) => setTaxId(e.target.value)}>
              <option value="">Default rate</option>
              {taxes.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.rate}%, {t.mode === 'inclusive' ? 'included in price' : 'added to price'})</option>
              ))}
            </select>
          </Field>
          <Field label="Unit" htmlFor="pm-unit">
            <select id="pm-unit" value={unit} onChange={(e) => setUnit(e.target.value)}>
              {(unitCodes.includes(unit) ? unitCodes : [unit, ...unitCodes]).map((u) => <option key={u} value={u}>{hardware ? Catalog.UNITS[u]?.[0] || u : u}</option>)}
            </select>
          </Field>
          {parentLike ? (
            <>
              {!old && !isPack ? (
                <Field label="Comes in sizes, colours or other options" row full>
                  <input type="checkbox" checked={wantsVariants} onChange={(e) => setWantsVariants(e.target.checked)} />
                </Field>
              ) : null}
              <Field label="Brand" htmlFor="pm-br" optional>
                <input id="pm-br" value={brand} onChange={(e) => setBrand(e.target.value)} />
              </Field>
              {['Pharmacy', 'Clinic'].includes(type) || genericName ? (
                <Field label="Generic name" htmlFor="pm-gn" optional>
                  <input id="pm-gn" value={genericName} onChange={(e) => setGenericName(e.target.value)} />
                </Field>
              ) : null}
              {!(old && (old.hasVariants || (old.recipe || []).length)) && !wantsVariants ? (
                <>
                  <Field label="A pack or box of another item" row full>
                    <input type="checkbox" checked={isPack} onChange={(e) => setIsPack(e.target.checked)} />
                  </Field>
                  {isPack ? (
                    <>
                      <Field label="Single item inside" htmlFor="pm-pack">
                        <select id="pm-pack" required value={packProductId} onChange={(e) => setPackProductId(e.target.value)}>
                          <option value="" disabled>Choose…</option>
                          {packCandidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </Field>
                      <Field label="How many inside" htmlFor="pm-packq">
                        <input id="pm-packq" type="number" step={1} min={1} required value={packQty} onChange={(e) => setPackQty(e.target.value)} />
                      </Field>
                    </>
                  ) : null}
                </>
              ) : null}
              {showTrack ? (
                <Field label="Stock tracking" htmlFor="pm-track">
                  <select id="pm-track" value={tracking} onChange={(e) => setTracking(e.target.value)}>
                    {TRACK.filter(([k]) => !wantsVariants || k !== 'serial' || hasSerialsModule).map(([k, l]) => (
                      <option key={k} value={k}>{l}</option>
                    ))}
                  </select>
                </Field>
              ) : null}
              {showMinStock ? (
                <Field label="Warn when stock falls to" htmlFor="pm-ms" optional>
                  <input id="pm-ms" type="number" min={0} step="any" value={minStock} onChange={(e) => setMinStock(e.target.value)} />
                </Field>
              ) : null}
              {suppliers.length ? (
                <Field label="Usual supplier" htmlFor="pm-sup">
                  <select id="pm-sup" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">None</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </Field>
              ) : null}
              {showWarranty ? (
                <Field label="Warranty in months" htmlFor="pm-wm" optional>
                  <input id="pm-wm" type="number" step={1} value={warrantyMonths} onChange={(e) => setWarrantyMonths(e.target.value)} />
                </Field>
              ) : null}
            </>
          ) : null}
          {child ? (
            <Field label="Warn when stock falls to" htmlFor="pm-ms" optional>
              <input id="pm-ms" type="number" min={0} step="any" value={minStock} onChange={(e) => setMinStock(e.target.value)} />
            </Field>
          ) : null}
        </div>

        {!old && wantsVariants && parentLike ? (
          <>
            <div className="section-title">Options</div>
            <p className="hint">One stock item is made for every combination, each with its own SKU and barcode.</p>
            <div className="grid cols-2">
              <Field label="First option" htmlFor="pm-o1">
                <input id="pm-o1" required value={opt1} onChange={(e) => setOpt1(e.target.value)} />
              </Field>
              <Field label="Choices, separated by commas" htmlFor="pm-v1">
                <input id="pm-v1" required placeholder="S, M, L, XL" value={val1} onChange={(e) => setVal1(e.target.value)} />
              </Field>
              <Field label="Second option" htmlFor="pm-o2" optional>
                <input id="pm-o2" value={opt2} onChange={(e) => setOpt2(e.target.value)} />
              </Field>
              <Field label="Choices, separated by commas" htmlFor="pm-v2" optional>
                <input id="pm-v2" placeholder="Black, White" value={val2} onChange={(e) => setVal2(e.target.value)} />
              </Field>
              {tracking === 'qty' && canAdjust ? (
                <Field label="Opening stock of each" htmlFor="pm-vs" optional>
                  <input id="pm-vs" type="number" value={vstock} onChange={(e) => setVstock(e.target.value)} />
                </Field>
              ) : null}
            </div>
          </>
        ) : null}

        {showOpening ? (
          <>
            <div className="section-title">Opening stock</div>
            {tracking === 'serial' ? (
              <Field label="Serial numbers / IMEI, one per line" htmlFor="pm-os" full optional>
                <textarea id="pm-os" rows={3} value={openSerials} onChange={(e) => setOpenSerials(e.target.value)} />
              </Field>
            ) : (
              <div className="grid cols-2">
                <Field label="Quantity now" htmlFor="pm-oq" optional>
                  <input id="pm-oq" type="number" min={0} step="any" value={openQty} onChange={(e) => setOpenQty(e.target.value)} />
                </Field>
                {tracking === 'batch' ? (
                  <>
                    <Field label="Batch number" htmlFor="pm-ob" optional>
                      <input id="pm-ob" value={openBatchNo} onChange={(e) => setOpenBatchNo(e.target.value)} />
                    </Field>
                    <Field label="Expiry date" htmlFor="pm-oe" optional>
                      <input id="pm-oe" type="date" value={openExpiry} onChange={(e) => setOpenExpiry(e.target.value)} />
                    </Field>
                  </>
                ) : null}
              </div>
            )}
          </>
        ) : null}

        {showUnits ? <UnitsEditor base={unit} sellPrice={Number(sellPrice) || 0} rows={units} onChange={setUnits} /> : null}
        <div className="section-title">More</div>
        <div className="grid cols-2">
          {hardware ? (
            <Field label="Description" htmlFor="pm-desc" full optional>
              <textarea id="pm-desc" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
          ) : null}
          <Field label="Barcode" htmlFor="pm-bc" hint={old ? '' : 'Leave blank to make one'} optional>
            <input id="pm-bc" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
          </Field>
          <Field label="SKU" htmlFor="pm-sku" hint={old ? '' : 'Leave blank to make one'} optional>
            <input id="pm-sku" value={sku} onChange={(e) => setSku(e.target.value)} />
          </Field>
          {!svc ? (
            <Field label="Ingredient or supply: don’t show at the till" row full>
              <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            </Field>
          ) : null}
          <Field label="Photo" htmlFor="pm-img" full optional>
            <input ref={fileRef} id="pm-img" type="file" accept="image/*" onChange={onPickImage} />
            {image ? <img src={image} alt="" style={{ width: 96, height: 96, objectFit: 'cover', marginTop: 8, borderRadius: 6 }} /> : null}
          </Field>
        </div>
      </form>
    </Modal>
  );
}
