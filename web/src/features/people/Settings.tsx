// Ports js/people.js:SCREENS.settings (65-80) and the small modals it opens
// (openBusinessModal, openTaxModal, openLoyalty, receipt/qr form modals,
// setModule, downloadBackup). Old-backup import is parked behind a toast for
// a follow-up; it's offline-only migration and its parser is non-trivial.

import { FormEvent, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Tabs } from '../../components/Tabs';
import { Icon } from '../../components/Icon';
import { Panel } from '../../components/Panel';
import { Modal } from '../../components/Modal';
import { Field } from '../../components/Field';
import { CurrencyPicker } from '../../components/CurrencyPicker';
import { api, ApiFail } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { todayISO } from '../../lib/time';
import { downloadBlob } from '../../lib/csv';
import { Catalog, brandLogo } from '../../lib/shared';
import { useInvalidateTenant } from '../../lib/tenant';
import { useUiStore } from '../../store/ui';
import { useSessionStore } from '../../store/session';
import type { BootstrapPayload } from '../../lib/tenant';

type SetTab = 'business' | 'tax' | 'till' | 'pay';

interface TaxRate {
  id: string; name: string; rate: number; mode: 'inclusive' | 'exclusive';
  effectiveDate: string; isDefault?: boolean | 0 | 1; active: boolean | 0 | 1;
}
interface PaymentProvider { name: string; connected: boolean }
interface Loyalty { on?: boolean; spend?: number; value?: number }

export function Settings() {
  const { tenant } = useOutletContext<{ tenant: BootstrapPayload }>();
  const employee = useSessionStore((s) => s.employee);
  const isAdmin = !!employee && Catalog.full(employee.role);

  const [tab, setTab] = useState<SetTab>(isAdmin ? 'business' : 'tax');
  const tabs: Array<{ key: SetTab; label: string }> = [
    ...(isAdmin ? [{ key: 'business' as SetTab, label: 'Business' }] : []),
    { key: 'tax', label: 'GST & prices' },
    { key: 'till', label: 'Till & receipts' },
    { key: 'pay', label: 'Payments' },
  ];

  return (
    <>
      <div className="tabbar">
        <Tabs<SetTab> tabs={tabs} active={tab} onChange={setTab} />
      </div>
      {tab === 'business' ? <BusinessTab tenant={tenant} /> : null}
      {tab === 'tax' ? <TaxTab tenant={tenant} /> : null}
      {tab === 'till' ? <TillTab tenant={tenant} /> : null}
      {tab === 'pay' ? <PayTab tenant={tenant} /> : null}
    </>
  );
}

/* ------------------------ Business tab ------------------------ */
function BusinessTab({ tenant }: { tenant: BootstrapPayload }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const b = tenant.business;
  const planModules = tenant.subscription.planModules;
  const planAllows = (k: string) => !planModules || planModules.includes(k);
  const [editing, setEditing] = useState(false);

  const setModule = useMutation({
    mutationFn: (v: { key: string; on: boolean }) =>
      api('PUT', '/settings', { modules: { [v.key]: v.on } }),
    onSuccess: () => { toast('Screens updated.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  async function downloadBackup() {
    toast('Preparing your backup…');
    try {
      const d = await api<unknown>('GET', '/export');
      downloadBlob(JSON.stringify(d), `${b.name.replace(/[^A-Za-z0-9]+/g, '-')}-backup-${todayISO()}.json`, 'application/json');
      toast('Backup downloaded.');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not back up.');
    }
  }

  const names = Object.fromEntries(Object.entries(Catalog.MODULES).map(([k, m]) => [k, m[0]]));
  const typeLabel = (Catalog.TYPES[b.type] || { label: b.type }).label;

  return (
    <div className="stack">
      <Panel title="Business details">
        <div className="set-row">
          <img src={b.logo || brandLogo()} alt="" className="img-prev" />
          <span className="grow">
            <b>{b.name}</b>
            <small>{[typeLabel, b.address, b.phone, b.email].filter(Boolean).join(' · ')}</small>
            {b.gstNo ? <small>GST / TPN {b.gstNo}</small> : null}
          </span>
          <button className="btn outline" onClick={() => setEditing(true)}>Edit</button>
        </div>
      </Panel>
      <Panel title="Screens for your business">
        <p className="hint">These come from your business type. Switch on others if you need them.</p>
        {Catalog.OPTIONAL.map((k) => {
          const on = tenant.modules.includes(k);
          const locked = !planAllows(k);
          return (
            <label key={k} className="set-row">
              <span className="grow"><b>{names[k]}</b></span>
              <input type="checkbox" className="sx-sw" checked={on} disabled={locked}
                onChange={(e) => setModule.mutate({ key: k, on: e.target.checked })} />
            </label>
          );
        })}
      </Panel>
      <Panel title="Backup">
        <div className="set-row">
          <span className="grow">
            <b>Download a copy of your data</b>
            <small>One file with all your records. Keep it somewhere safe. The server also makes its own backups.</small>
          </span>
          <button className="btn outline" onClick={downloadBackup}><Icon name="download" />Download</button>
        </div>
        <div className="set-row">
          <span className="grow">
            <b>Bring in a backup from the old version</b>
            <small>Adds products, customers and suppliers from the old .json backup. Old sales are not brought in.</small>
          </span>
          <button className="btn outline" onClick={() => toast('Old-backup import lands later; use the vanilla app at :4000 for now.')}>Choose file</button>
        </div>
      </Panel>
      {editing ? <BusinessModal tenant={tenant} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

function BusinessModal({ tenant, onClose }: { tenant: BootstrapPayload; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const b = tenant.business;

  const [name, setName] = useState(b.name);
  const [type, setType] = useState(b.type);
  const [ownerName, setOwnerName] = useState(b.ownerName || '');
  const [phone, setPhone] = useState(b.phone || '');
  const [email, setEmail] = useState(b.email || '');
  const [gstNo, setGstNo] = useState(b.gstNo || '');
  const [address, setAddress] = useState(b.address || '');
  const [logo, setLogo] = useState(b.logo || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function onPickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setLogo(String(r.result || ''));
    r.readAsDataURL(f);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('PUT', '/business', { name, type, ownerName, phone, email, gstNo, address, logo });
      invalidate();
      toast('Business details saved.');
      onClose();
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="biz-form" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal title="Business details" wide onClose={onClose} footer={footer} error={error}>
      <form id="biz-form" onSubmit={submit} autoComplete="off">
        <div className="grid cols-2">
          <Field label="Business name" htmlFor="bz-name"><input id="bz-name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Business type" htmlFor="bz-type" hint="Changes which screens you see. No records are lost.">
            <select id="bz-type" value={type} onChange={(e) => setType(e.target.value)}>
              {Object.entries(Catalog.TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Owner" htmlFor="bz-owner"><input id="bz-owner" required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} /></Field>
          <Field label="Phone" htmlFor="bz-phone"><input id="bz-phone" required value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Email (used to sign in)" htmlFor="bz-email"><input id="bz-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="GST / TPN number" htmlFor="bz-gst" optional><input id="bz-gst" value={gstNo} onChange={(e) => setGstNo(e.target.value)} /></Field>
          <Field label="Address" htmlFor="bz-addr" full optional><input id="bz-addr" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
          <Field label="Logo" htmlFor="bz-logo" full optional hint="Shown on receipts and in the menu.">
            <input id="bz-logo" type="file" accept="image/*" onChange={onPickLogo} />
            {logo ? <img src={logo} alt="" style={{ width: 96, height: 96, objectFit: 'contain', marginTop: 8 }} /> : null}
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------ Tax tab ------------------------ */
function TaxTab({ tenant }: { tenant: BootstrapPayload }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const settings = (tenant.business.settings || {}) as { gstRegistered?: boolean };
  const taxrates = (tenant.taxrates as unknown as TaxRate[]) || [];
  const pricing = (tenant.business.pricing || {}) as Record<string, number>;
  const [addOpen, setAddOpen] = useState(false);

  const setReg = useMutation({
    mutationFn: (on: boolean) => api('PUT', '/settings', { gstRegistered: on }),
    onSuccess: () => { toast('Setting saved.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  const toggleRate = useMutation({
    mutationFn: (id: string) => api('POST', `/tax-rates/${id}/toggle`, {}),
    onSuccess: () => { toast('Rate updated.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  const defaultRate = useMutation({
    mutationFn: (id: string) => api('POST', `/tax-rates/${id}/default`, {}),
    onSuccess: () => { toast('Default rate changed.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  const savePricing = useMutation({
    mutationFn: (v: { type: string; percent: string }) => api('PUT', '/pricing', v),
    onSuccess: () => { toast('Discount saved.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  const customers = (tenant.customers as unknown as Array<{ type?: string }>) || [];
  const seenTypes = [...new Set([
    'Regular Customer', 'VIP Customer', 'Wholesale Customer', 'Credit Customer',
    ...customers.map((c) => c.type || '').filter(Boolean),
    ...Object.keys(pricing),
  ])].filter((t) => t !== 'Walk-in');

  return (
    <div className="stack">
      <Panel title="GST" action={<button className="btn sm primary" onClick={() => setAddOpen(true)}><Icon name="plus" size={16} />Add rate</button>}>
        <label className="set-row">
          <span className="grow">
            <b>My business is registered for GST</b>
            <small>When this is off, no GST is added to sales.</small>
          </span>
          <input type="checkbox" className="sx-sw" checked={settings.gstRegistered !== false}
            onChange={(e) => setReg.mutate(e.target.checked)} />
        </label>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th className="num">Rate</th><th>How it’s charged</th><th>From</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {taxrates.length ? taxrates.map((t) => (
                <tr key={t.id}>
                  <td className="strong">{t.name}</td>
                  <td className="num mono">{t.rate}%</td>
                  <td>{t.mode === 'inclusive' ? 'Included in the price' : 'Added to the price'}</td>
                  <td>{fmtDate(t.effectiveDate)}</td>
                  <td>
                    {t.isDefault ? <span className="pill status-New">Default</span> : null}{' '}
                    <span className={`pill ${t.active ? 'status-Completed' : ''}`}>{t.active ? 'Active' : 'Inactive'}</span>
                  </td>
                  <td>
                    <span className="actions">
                      {t.active && !t.isDefault ? (
                        <button className="btn sm outline" onClick={() => defaultRate.mutate(t.id)}>Make default</button>
                      ) : null}
                      {!t.isDefault ? (
                        <button className="btn sm outline" onClick={() => toggleRate.mutate(t.id)}>{t.active ? 'Deactivate' : 'Activate'}</button>
                      ) : null}
                    </span>
                  </td>
                </tr>
              )) : <tr><td colSpan={6} className="empty-state">No rates.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="hint">Changing a rate affects future sales only. Confirm rates and exemptions with the Department of Revenue and Customs.</p>
      </Panel>
      <Panel title="Discounts by customer type">
        <p className="hint">Taken off the bill automatically. GST is worked out after the discount.</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Customer type</th><th className="num">Discount %</th></tr></thead>
            <tbody>
              {seenTypes.map((t) => (
                <tr key={t}>
                  <td>{t}</td>
                  <td className="num">
                    <input type="number" min={0} max={100} step="0.5" className="num-in" aria-label={`${t} discount`}
                      defaultValue={pricing[t] || 0}
                      onBlur={(e) => savePricing.mutate({ type: t, percent: e.target.value })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Currency">
        <CurrencyCard tenant={tenant} />
      </Panel>
      {addOpen ? <TaxModal onClose={() => setAddOpen(false)} /> : null}
    </div>
  );
}

function CurrencyCard({ tenant }: { tenant: BootstrapPayload }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const b = tenant.business;
  const set = useMutation({
    mutationFn: (v: { baseCurrency?: string; displayCurrency?: string }) => api('PUT', '/business', v),
    onSuccess: () => { toast('Currency saved.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });
  return (
    <div className="grid cols-2">
      <Field label="Currency you price in (amounts are stored in this)">
        <CurrencyPicker id="s-base" value={b.baseCurrency} onChange={(c) => set.mutate({ baseCurrency: c })} />
      </Field>
      <Field label="Display / bill in (converted at the current exchange rate)">
        <CurrencyPicker id="s-disp" value={b.displayCurrency || b.baseCurrency} onChange={(c) => set.mutate({ displayCurrency: c })} />
      </Field>
    </div>
  );
}

function TaxModal({ onClose }: { onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [name, setName] = useState('');
  const [rate, setRate] = useState<string>('');
  const [mode, setMode] = useState<'inclusive' | 'exclusive'>('exclusive');
  const [effectiveDate, setEffectiveDate] = useState(todayISO());
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('POST', '/tax-rates', { name, rate: Number(rate), mode, effectiveDate, isDefault });
      invalidate();
      toast('Rate added.');
      onClose();
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="tax-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </>
  );

  return (
    <Modal title="Add GST rate" onClose={onClose} footer={footer} error={error}>
      <form id="tax-form" onSubmit={submit}>
        <Field label="Name" htmlFor="tx-n"><input id="tx-n" required placeholder="GST 5%" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Rate %" htmlFor="tx-r"><input id="tx-r" type="number" step="0.01" required value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <Field label="How it’s charged" htmlFor="tx-m">
          <select id="tx-m" value={mode} onChange={(e) => setMode(e.target.value as 'inclusive' | 'exclusive')}>
            <option value="exclusive">Added to the price</option>
            <option value="inclusive">Included in the price</option>
          </select>
        </Field>
        <Field label="From" htmlFor="tx-d"><input id="tx-d" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} /></Field>
        <Field label="Use as the default rate" row>
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
        </Field>
      </form>
    </Modal>
  );
}

/* ------------------------ Till tab ------------------------ */
function TillTab({ tenant }: { tenant: BootstrapPayload }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const settings = (tenant.business.settings || {}) as {
    requireShift?: boolean; requireReference?: boolean; blockOverLimit?: boolean;
    receiptNote?: string; loyalty?: Loyalty;
  };
  const loyal = settings.loyalty || { on: false, spend: 100, value: 1 };
  const [editReceipt, setEditReceipt] = useState(false);
  const [editLoyalty, setEditLoyalty] = useState(false);

  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) => api('PUT', '/settings', v),
    onSuccess: () => { toast('Setting saved.'); invalidate(); },
    onError: (e: Error) => toast(e.message),
  });

  const sw = (key: string, on: boolean, title: string, text: string) => (
    <label className="set-row" key={key}>
      <span className="grow"><b>{title}</b><small>{text}</small></span>
      <input type="checkbox" className="sx-sw" checked={on} onChange={(e) => save.mutate({ [key]: e.target.checked })} />
    </label>
  );

  return (
    <div className="stack">
      <Panel title="At the till">
        {sw('requireShift', !!settings.requireShift, 'Open the till before selling', 'Cashiers count the cash at the start and the end, so differences show up.')}
        {sw('requireReference', !!settings.requireReference, 'Ask for a transaction reference', 'Bank and wallet payments can’t be saved without one.')}
        {sw('blockOverLimit', !!settings.blockOverLimit, 'Stop credit sales over the limit', 'When this is off, the cashier only gets a warning.')}
      </Panel>
      <Panel title="Loyalty points">
        <div className="set-row">
          <span className="grow">
            <b>{loyal.on ? 'On' : 'Off'}</b>
            <small>
              {loyal.on
                ? `1 point for every Nu. ${loyal.spend} spent. Each point is worth Nu. ${loyal.value}.`
                : 'Give customers points they can spend later.'}
            </small>
          </span>
          <button className="btn outline" onClick={() => setEditLoyalty(true)}>Change</button>
        </div>
      </Panel>
      <Panel title="Receipt">
        <div className="set-row">
          <span className="grow">
            <b>Message at the bottom</b>
            <small>{settings.receiptNote || 'Thank you. Please come again.'}</small>
          </span>
          <button className="btn outline" onClick={() => setEditReceipt(true)}>Change</button>
        </div>
      </Panel>
      {editReceipt ? <ReceiptNoteModal initial={settings.receiptNote || ''} onClose={() => setEditReceipt(false)} /> : null}
      {editLoyalty ? <LoyaltyModal initial={loyal} onClose={() => setEditLoyalty(false)} /> : null}
    </div>
  );
}

function ReceiptNoteModal({ initial, onClose }: { initial: string; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [note, setNote] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('PUT', '/settings', { receiptNote: note });
      invalidate();
      toast('Receipt message saved.');
      onClose();
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally { setBusy(false); }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="rn-form" disabled={busy}>Save</button>
    </>
  );
  return (
    <Modal title="Receipt message" onClose={onClose} footer={footer} error={error}>
      <form id="rn-form" onSubmit={submit}>
        <Field label="Message" htmlFor="rn-t" optional>
          <textarea id="rn-t" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

function LoyaltyModal({ initial, onClose }: { initial: Loyalty; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [on, setOn] = useState(!!initial.on);
  const [spend, setSpend] = useState<string>(String(initial.spend || 100));
  const [value, setValue] = useState<string>(String(initial.value || 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('PUT', '/settings', { loyalty: { on, spend: Number(spend), value: Number(value) } });
      invalidate();
      toast('Loyalty points saved.');
      onClose();
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally { setBusy(false); }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="loy-form" disabled={busy}>Save</button>
    </>
  );
  return (
    <Modal title="Loyalty points" onClose={onClose} footer={footer} error={error}>
      <form id="loy-form" onSubmit={submit}>
        <Field label="Give points on sales to named customers" row>
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        </Field>
        <Field label="Spend for 1 point" htmlFor="loy-s">
          <input id="loy-s" type="number" min={1} value={spend} onChange={(e) => setSpend(e.target.value)} />
        </Field>
        <Field label="Value of 1 point" htmlFor="loy-v">
          <input id="loy-v" type="number" step="0.01" min={0.01} value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

/* ------------------------ Payments tab ------------------------ */
function PayTab({ tenant }: { tenant: BootstrapPayload }) {
  const [editQr, setEditQr] = useState(false);
  const settings = (tenant.business.settings || {}) as { qrImage?: string; qrLabel?: string };
  const providers = useQuery({
    queryKey: ['payment-providers'],
    queryFn: () => api<PaymentProvider[]>('GET', '/payment-providers'),
    staleTime: 60_000,
  });
  return (
    <div className="stack">
      <Panel title="Your payment QR">
        <div className="set-row">
          {settings.qrImage ? (
            <img src={settings.qrImage} alt="Your payment QR" className="img-prev" style={{ width: 96, height: 96 }} />
          ) : null}
          <span className="grow">
            <b>{settings.qrImage ? settings.qrLabel || 'Shown at the till' : 'No QR added'}</b>
            <small>Add the QR picture from your bank or wallet. Cashiers can show it at the till. Payments still have to be checked by a person.</small>
          </span>
          <button className="btn outline" onClick={() => setEditQr(true)}>Change</button>
        </div>
      </Panel>
      <Panel title="Automatic payment confirmation">
        {!providers.data ? <div className="loading-state" role="status"><span className="spin" />Loading…</div> : (
          <>
            {providers.data.map((p) => (
              <div key={p.name} className="set-row">
                <span className="grow">
                  <b>{p.name}</b>
                  <small>Needs a merchant agreement, the provider’s official API details and credentials on the server.</small>
                </span>
                <span className="pill">{p.connected ? 'Connected' : 'Not connected'}</span>
              </div>
            ))}
            <p className="hint">Until a provider is connected, bank, wallet and card payments are saved as “Unchecked”. Someone then compares them with the bank statement in Payments.</p>
          </>
        )}
      </Panel>
      {editQr ? <QrModal initial={settings} onClose={() => setEditQr(false)} /> : null}
    </div>
  );
}

function QrModal({ initial, onClose }: { initial: { qrLabel?: string; qrImage?: string }; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const [qrLabel, setQrLabel] = useState(initial.qrLabel || '');
  const [qrImage, setQrImage] = useState(initial.qrImage || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setQrImage(String(r.result || ''));
    r.readAsDataURL(f);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('PUT', '/settings', { qrLabel, qrImage });
      invalidate();
      toast('Payment QR saved.');
      onClose();
    } catch (x) {
      setError(x instanceof ApiFail ? x.message : 'Could not save.');
    } finally { setBusy(false); }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="qr-form" disabled={busy}>Save</button>
    </>
  );
  return (
    <Modal title="Payment QR" onClose={onClose} footer={footer} error={error}>
      <form id="qr-form" onSubmit={submit}>
        <Field label="Name shown under it" htmlFor="qr-l" optional>
          <input id="qr-l" value={qrLabel} onChange={(e) => setQrLabel(e.target.value)} />
        </Field>
        <Field label="QR picture" htmlFor="qr-i" hint="Use a clear picture of the QR only.">
          <input id="qr-i" type="file" accept="image/*" onChange={onPick} />
          {qrImage ? <img src={qrImage} alt="" style={{ width: 96, height: 96, marginTop: 8 }} /> : null}
        </Field>
      </form>
    </Modal>
  );
}
