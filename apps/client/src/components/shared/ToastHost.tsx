import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useAppStore } from '@/stores/useAppStore';

export const ToastHost: React.FC = () => {
  const { toasts, dismissToast } = useAppStore();
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon =
          t.tone === 'success'
            ? CheckCircle2
            : t.tone === 'warning'
              ? AlertTriangle
              : t.tone === 'error'
                ? XCircle
                : Info;
        const iconColor =
          t.tone === 'success'
            ? 'text-emerald-500'
            : t.tone === 'warning'
              ? 'text-amber-500'
              : t.tone === 'error'
                ? 'text-rose-500'
                : 'text-brand';

        return (
          <div
            key={t.id}
            className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl border border-line-strong bg-elevated px-3.5 py-2.5 text-sm text-ink shadow-float"
          >
            <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
            <span className="leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="ml-1 rounded p-0.5 text-ink-muted hover:bg-subtle hover:text-ink"
              aria-label="关闭提示"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
