import { FormEvent, useState, type ReactNode } from 'react';
import { Modal } from './Modal';

// FormModal is a Modal with an opinionated save/cancel footer and a <form>
// element that submits on Enter. Matches js/ui.js:51-53 shape.
//
// This is the thin shell — concrete field layouts live at the call site via
// <Field> + plain inputs. The vanilla openFormModal builds inputs from a
// declarative spec; we prefer JSX because the per-field editing in later
// phases (modifiers, serials, dynamic row counts) is awkward in config form.
export interface FormModalProps {
  title: string;
  wide?: boolean;
  onClose: () => void;
  onSubmit: (form: FormData) => Promise<unknown> | unknown;
  button?: string;
  children: ReactNode;
}

export function FormModal({ title, wide, onClose, onSubmit, button = 'Save', children }: FormModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await onSubmit(data);
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn primary" form="dynform" disabled={busy}>
        {busy ? 'Saving…' : button}
      </button>
    </>
  );

  return (
    <Modal title={title} wide={wide} onClose={onClose} footer={footer} error={error}>
      <form id="dynform" onSubmit={submit} autoComplete="off">
        {children}
      </form>
    </Modal>
  );
}
