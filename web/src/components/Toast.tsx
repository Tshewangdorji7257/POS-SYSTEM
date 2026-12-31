import { useEffect } from 'react';
import { useUiStore } from '../store/ui';

// Vanilla reads S.toastMsg and renders `.toast`. aria-live region for screen
// readers — kept outside the toast element because the message changes.
export function Toast() {
  const toast = useUiStore((s) => s.toast);
  const clear = useUiStore((s) => s.showToast);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => clear(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast, clear]);
  return (
    <div aria-live="polite" aria-atomic="true">
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
