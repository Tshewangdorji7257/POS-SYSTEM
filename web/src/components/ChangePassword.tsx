import { useState, type FormEvent } from 'react';
import { Field } from './Field';
import { Modal } from './Modal';
import { api } from '../lib/api';
import { useUiStore } from '../store/ui';

export function ChangePassword({ onClose }: { onClose: () => void }) {
  const toast = useUiStore((s) => s.showToast);
  const [v, setV] = useState({ current: '', password: '', again: '' }), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (v.password !== v.again) { setError('The two new passwords are different.'); return; }
    setBusy(true); setError('');
    try { await api('POST', '/auth/password', { current: v.current, password: v.password }); toast('Password changed. Other devices have been signed out.'); onClose(); }
    catch (x) { setError((x as Error).message); setBusy(false); }
  }
  const box = (k: keyof typeof v, label: string, auto: string) => (
    <Field label={label} htmlFor={`cp-${k}`}><input id={`cp-${k}`} type="password" required minLength={k === 'current' ? undefined : 8} autoComplete={auto} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>
  );
  return (
    <Modal title="Change password" onClose={onClose} error={error} footer={<>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" form="cp-form" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    </>}>
      <form id="cp-form" onSubmit={submit}>{box('current', 'Current password', 'current-password')}{box('password', 'New password (at least 8 characters)', 'new-password')}{box('again', 'Repeat the new password', 'new-password')}</form>
    </Modal>
  );
}
