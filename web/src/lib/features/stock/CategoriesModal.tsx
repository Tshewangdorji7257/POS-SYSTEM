// The category list of a hardware store: groups, and the categories in them. Kept in the database.
import { FormEvent, useMemo, useState } from 'react';
import { Modal } from '../../../components/Modal';
import { Field } from '../../../components/Field';
import { Icon } from '../../../components/Icon';
import { api, ApiFail } from '../../api';
import { useInvalidateTenant, type BootstrapCategory, type BootstrapPayload } from '../../tenant';
import { useUiStore } from '../../../store/ui';

const ICONS: Array<[string, string]> = [['building', 'Bricks'], ['electrical', 'Electricity'], ['plumbing', 'Water tap'], ['paint', 'Paint roller'], ['tools', 'Tools'], ['products', 'Box']];

export function CategoriesModal({ tenant, onClose }: { tenant: BootstrapPayload; onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const invalidate = useInvalidateTenant();
  const cats = tenant.categories, groups = useMemo(() => [...new Set(cats.map((c) => c.groupName))], [cats]);
  const used = useMemo(() => { const n: Record<string, number> = {}; (tenant.products as Array<{ category?: string; active?: boolean }>).forEach((p) => { if (p.active && p.category) n[p.category.toLowerCase()] = (n[p.category.toLowerCase()] || 0) + 1; }); return n; }, [tenant.products]);
  const [editing, setEditing] = useState<BootstrapCategory | null>(null);
  const [group, setGroup] = useState(groups[0] || '');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState(cats[0]?.icon || 'products');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const start = (c: BootstrapCategory | null) => { setEditing(c); setName(c?.name || ''); if (c) { setGroup(c.groupName); setIcon(c.icon); } setError(''); };

  async function run(work: () => Promise<unknown>, done: string) {
    if (busy) return; setBusy(true); setError('');
    try { await work(); invalidate(); toast(done); start(null); } catch (x) { setError(x instanceof ApiFail ? x.message : 'Could not save.'); } finally { setBusy(false); }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => api(editing ? 'PUT' : 'POST', editing ? `/categories/${editing.id}` : '/categories', { group, name, icon }), editing ? 'Category changed.' : `${name} added.`); };

  return (
    <Modal title="Categories" wide onClose={onClose} error={error} footer={<button className="btn outline" onClick={onClose}>Close</button>}>
      <form onSubmit={submit} autoComplete="off">
        <div className="grid cols-3">
          <Field label={editing ? 'Rename' : 'New category'} htmlFor="ct-n"><input id="ct-n" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Group" htmlFor="ct-g"><input id="ct-g" required maxLength={60} list="ct-groups" value={group}
            onChange={(e) => { setGroup(e.target.value); const c = cats.find((x) => x.groupName === e.target.value); if (c) setIcon(c.icon); }} />
            <datalist id="ct-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></Field>
          <Field label="Icon" htmlFor="ct-i"><div className="type-pick"><span className="kpi-ic"><Icon name={icon} /></span><select id="ct-i" value={icon} onChange={(e) => setIcon(e.target.value)}>{ICONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div></Field>
        </div>
        <button className="btn primary" type="submit" disabled={busy}>{editing ? 'Save' : 'Add category'}</button>
        {editing ? <button className="btn ghost" type="button" onClick={() => start(null)}>Cancel</button> : null}
      </form>
      {groups.map((g) => (
        <div key={g}>
          <h3 className="sub-h">{g}</h3>
          <div className="mini-list">{cats.filter((c) => c.groupName === g).map((c) => (
            <div className="mini-row" key={c.id}>
              <span className="kpi-ic"><Icon name={c.icon} size={16} /></span>
              <span className="grow"><b>{c.name}</b><small>{used[c.name.toLowerCase()] || 0} products</small></span>
              <button className="icon-btn sm" aria-label={`Edit ${c.name}`} onClick={() => start(c)}><Icon name="edit" size={16} /></button>
              <button className="icon-btn sm danger" aria-label={`Delete ${c.name}`} disabled={busy} onClick={() => { if (window.confirm(`Delete the category ${c.name}?`)) void run(() => api('DELETE', `/categories/${c.id}`), 'Category deleted.'); }}><Icon name="trash" size={16} /></button>
            </div>
          ))}</div>
        </div>
      ))}
    </Modal>
  );
}
