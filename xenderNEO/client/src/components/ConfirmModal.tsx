import { useEffect } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
  onConfirm: () => void | Promise<void>;
}

interface ConfirmModalProps {
  dialog: ConfirmDialogState | null;
  onCancel: () => void;
}

export default function ConfirmModal({ dialog, onCancel }: ConfirmModalProps) {
  useEffect(() => {
    if (!dialog) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog, onCancel]);

  if (!dialog) return null;

  const isDanger = (dialog.tone ?? 'danger') === 'danger';

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={onCancel}
    >
      <div
        className="neo-surface rounded-2xl p-6 w-full max-w-sm flex flex-col gap-4 border border-[var(--neo-border-strong)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isDanger ? 'bg-rose-500/15 text-rose-500' : 'bg-amber-500/15 text-amber-500'
              }`}
            >
              {isDanger ? <Trash2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
            </div>
            <h2 id="confirm-modal-title" className="text-base font-bold neo-text">
              {dialog.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="focus-neo p-1 rounded-lg neo-hover neo-muted"
            aria-label="Close confirmation dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm neo-muted leading-relaxed">{dialog.message}</p>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="focus-neo py-2.5 px-4 rounded-xl neo-elevated neo-text hover:neo-hover text-sm font-semibold"
          >
            {dialog.cancelLabel || 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => {
              const fn = dialog.onConfirm;
              onCancel();
              void fn();
            }}
            className={`focus-neo inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-white text-sm font-semibold ${
              isDanger ? 'bg-rose-500 hover:bg-rose-600' : 'bg-amber-500 hover:bg-amber-600'
            }`}
          >
            {isDanger && <Trash2 className="w-4 h-4" />}
            {dialog.confirmLabel || 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}
