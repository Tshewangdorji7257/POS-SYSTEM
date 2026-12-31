// Pickers the POS screen opens when the clicked product isn't a plain line:
// variants (hasVariants), modifier groups (groupsOf), and serial numbers
// (tracking === 'serial'). Ported from js/pos.js:51 pickVariant, 52 pickAddons
// and 58 pickSerials. Each returns a single-file closure instead of poking a
// render() call like the vanilla page does, so the POS state stays in one store.

import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Icon } from '../../components/Icon';
import { api } from '../../lib/api';
import { money } from '../../lib/currency';
import type { CartLine, ModifierGroup, ModifierOption, Product } from './pricing';

interface VariantPickerProps {
  parent: Product;
  variants: Product[];
  onPick: (id: string) => void;
  onClose: () => void;
}
export function VariantPicker({ parent, variants, onPick, onClose }: VariantPickerProps) {
  return (
    <Modal title={parent.name} onClose={onClose}>
      <p className="hint">Choose one.</p>
      <div className="variant-grid">
        {variants.length ? variants.map((c) => {
          const off = !c.untracked && (c.stock ?? 0) <= 0;
          return (
            <button key={c.id} type="button" className="btn outline" disabled={off}
              onClick={() => { onClose(); onPick(c.id); }}>
              <span>
                <b>{Object.values(c.attrs || {}).join(' / ') || c.name}</b>
                <small>{money(c.sellPrice)} · {c.untracked ? 'Available' : (c.stock ?? 0) <= 0 ? 'Out of stock' : `${c.stock} in stock`}</small>
              </span>
            </button>
          );
        }) : <div className="empty-state">No sizes or colours have been added.</div>}
      </div>
    </Modal>
  );
}

interface AddonsPickerProps {
  product: Product;
  groups: ModifierGroup[];
  line?: CartLine;
  onSave: (mods: ModifierOption[], note: string) => void;
  onClose: () => void;
}
export function AddonsPicker({ product, groups, line, onSave, onClose }: AddonsPickerProps) {
  const [on, setOn] = useState<string[]>(() => (line?.modifiers || []).map((m) => m.groupId + '|' + m.option));
  const [note, setNote] = useState<string>(line?.note || '');
  const [error, setError] = useState('');

  const toggle = (gid: string, name: string) => {
    const k = gid + '|' + name;
    const g = groups.find((x) => x.id === gid)!;
    const mine = on.filter((x) => x.startsWith(gid + '|'));
    if (on.includes(k)) setOn(on.filter((x) => x !== k));
    else {
      let next = on;
      if (mine.length >= g.maxPick) next = next.filter((x) => x !== mine[0]);
      setOn([...next, k]);
    }
    setError('');
  };

  const save = () => {
    const mods: ModifierOption[] = [];
    for (const g of groups) {
      const picks = g.options.filter((o) => on.includes(g.id + '|' + o.name));
      if (picks.length < g.minPick) { setError(`Choose ${g.name}.`); return; }
      picks.forEach((o) => mods.push({ groupId: g.id, option: o.name }));
    }
    onSave(mods, note);
    onClose();
  };

  return (
    <Modal title={product.name} onClose={onClose} error={error}
      footer={<><button className="btn outline" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>{line ? 'Save' : 'Add to sale'}</button></>}>
      {groups.map((g) => (
        <div key={g.id}>
          <div className="perm-head">
            {g.name}
            <span>{g.minPick ? `Choose ${g.minPick === g.maxPick ? g.minPick : `${g.minPick} to ${g.maxPick}`}` : `Optional, up to ${g.maxPick}`}</span>
          </div>
          <div className="variant-grid">
            {g.options.map((o) => {
              const k = g.id + '|' + o.name;
              const chosen = on.includes(k);
              return (
                <button key={o.name} type="button" className={`btn ${chosen ? 'primary' : 'outline'}`}
                  aria-pressed={chosen} onClick={() => toggle(g.id, o.name)}>
                  <span>
                    <b>{o.name}</b>
                    <small>{o.price ? '+ ' + money(o.price) : 'No extra charge'}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="addon-note">Kitchen note <i>optional</i></label>
        <input id="addon-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

interface SerialPickerProps {
  product: Product;
  line?: CartLine;
  usedElsewhere: string[];
  onSave: (serials: string[]) => void;
  onClose: () => void;
}
interface SerialRow { serial: string; status: string; branchId?: string }
export function SerialsPicker({ product, line, usedElsewhere, onSave, onClose }: SerialPickerProps) {
  const [list, setList] = useState<SerialRow[]>([]);
  const [on, setOn] = useState<string[]>(() => line?.serials || []);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    let cancel = false;
    api<SerialRow[]>('GET', `/serials?productId=${product.id}`)
      .then((rows) => { if (!cancel) setList(rows); })
      .catch((e) => { if (!cancel) setLoadErr(String((e as Error).message || 'Could not load serials.')); });
    return () => { cancel = true; };
  }, [product.id]);

  const query = q.trim().toLowerCase();
  const filtered = list.filter((s) => !usedElsewhere.includes(s.serial) && s.serial.toLowerCase().includes(query)).slice(0, 100);
  const toggle = (s: string) => { setOn((cur) => cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]); setError(''); };

  const save = () => {
    if (!on.length) { setError('Choose at least one serial number.'); return; }
    onSave(on);
    onClose();
  };

  return (
    <Modal title={`${product.name}: choose serial numbers`} onClose={onClose} error={error || loadErr}
      footer={<><button className="btn outline" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>Add to sale</button></>}>
      <div className="field">
        <label htmlFor="serial-q">Scan or search</label>
        <input id="serial-q" value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const hit = list.find((s) => s.serial.toLowerCase() === e.currentTarget.value.trim().toLowerCase());
            if (!hit) { setError('That serial number is not in stock.'); return; }
            if (usedElsewhere.includes(hit.serial)) { setError('That serial is already on this sale.'); return; }
            setQ(''); setError('');
            if (!on.includes(hit.serial)) setOn([...on, hit.serial]);
          }} />
      </div>
      <div className="tick-list">
        {filtered.length ? filtered.map((s) => (
          <label key={s.serial}>
            <input type="checkbox" checked={on.includes(s.serial)} onChange={() => toggle(s.serial)} />
            <span className="mono">{s.serial}</span>
          </label>
        )) : <div className="empty-state">No serial number matches.</div>}
      </div>
      <p className="hint">{on.length} chosen</p>
    </Modal>
  );
}

interface HoldPromptProps {
  defaultLabel: string;
  onSubmit: (label: string) => Promise<void> | void;
  onClose: () => void;
}
export function HoldPrompt({ defaultLabel, onSubmit, onClose }: HoldPromptProps) {
  const [label, setLabel] = useState(defaultLabel);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) { setError('Name for this sale is required.'); return; }
    try { await onSubmit(label.trim()); onClose(); }
    catch (x) { setError(String((x as Error).message || 'Could not hold the sale.')); }
  };
  return (
    <Modal title="Hold this sale" onClose={onClose} error={error}
      footer={<><button type="button" className="btn outline" onClick={onClose}>Cancel</button>
        <button type="submit" form="hold-form" className="btn primary">Hold</button></>}>
      <form id="hold-form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="hold-label">Name for this sale</label>
          <input id="hold-label" required value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
      </form>
    </Modal>
  );
}

export function emptyStub(): null { return null; }
void Icon; // retained import for parity if additional pickers land later
