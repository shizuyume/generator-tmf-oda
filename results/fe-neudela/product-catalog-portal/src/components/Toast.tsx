import { useCallback, useEffect, useRef, useState } from 'react';
import { NeuronAlert } from 'neudela';
import { TEXT } from '../text';

// NEUDELA GAP: there is no Snackbar/Toast primitive. This stands in for the MUI-style
// Snackbar of the craco prototype: a NeuronAlert pinned bottom-right that auto-hides.

export type ToastSeverity = 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: number;
  message: string;
  severity: ToastSeverity;
}

export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const seq = useRef(0);

  const showToast = useCallback((message: string, severity: ToastSeverity = 'success') => {
    seq.current += 1;
    setToast({ id: seq.current, message, severity });
  }, []);

  // by its id: an alert reports that it was dismissed once it has faded out, and by then the next message may be there
  const closeToast = useCallback((id: number) => setToast((t) => (t?.id === id ? null : t)), []);

  return { toast, showToast, closeToast };
}

export function Toast({
  toast,
  onClose,
}: Readonly<{ toast: ToastMessage | null; onClose: (id: number) => void }>) {
  useEffect(() => {
    if (!toast) return;
    // a success is glanced at; anything else has to be read
    const timer = setTimeout(() => onClose(toast.id), toast.severity === 'success' ? 4000 : 10000);
    return () => clearTimeout(timer);
  }, [toast, onClose]);

  if (!toast) return null;

  return (
    // the ✕ of NeuronAlert only has an English name
    <div ref={(box) => box?.querySelector('.neuron-alert__close')?.setAttribute('aria-label', TEXT.dialog.dismiss)} className="lab-toast" aria-live="polite">
      {/* key remounts the alert so a new message is never stuck in its dismissed state */}
      <NeuronAlert
        key={toast.id}
        variant={toast.severity === 'error' ? 'danger' : toast.severity}
        title={toast.severity === 'error' ? TEXT.problems.failed : toast.message}
        description={toast.severity === 'error' ? toast.message : undefined}
        dismissible
        onDismiss={() => onClose(toast.id)}
      />
    </div>
  );
}
