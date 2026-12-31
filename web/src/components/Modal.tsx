import { useEffect, useRef, type ReactNode } from 'react';

// From js/ui.js:47-55. DOM:
//   <div class="modal-backdrop"><div class="modal {wide?}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
//     <button class="modal-close" aria-label="Close">×</button>
//     <h2 id="modal-title">{title}</h2>
//     {body}
//     <div class="form-error" role="alert">{error}</div>
//     <div class="row modal-foot">{cancel}{save}</div>
//   </div></div>
export interface ModalProps {
  title: string;
  wide?: boolean;
  onClose: () => void;
  footer?: ReactNode;
  error?: string;
  children: ReactNode;
}

export function Modal({ title, wide, onClose, footer, error, children }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // Escape closes, and body scrolling is locked while the modal is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  // Focus the first focusable control on mount (matches js/ui.js:54)
  useEffect(() => {
    if (window.innerWidth <= 900) return;
    const el = dialogRef.current?.querySelector<HTMLElement>('input:not([type=hidden]):not([type=file]),select,textarea,button');
    el?.focus();
  }, []);

  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={dialogRef}>
        <button className="modal-close" aria-label="Close" onClick={onClose}>&times;</button>
        <h2 id="modal-title">{title}</h2>
        {children}
        <div className="form-error" role="alert">{error || ''}</div>
        {footer ? <div className="row modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
