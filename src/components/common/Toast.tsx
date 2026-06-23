'use client';

/**
 * NEOVLE — Toast Notification System
 *
 * Self-contained toast provider + hook. Intentionally separate from the
 * project store (LenticularProject) to avoid coupling UI notifications
 * with domain state.
 *
 * Usage:
 *   // Wrap root with <ToastProvider>
 *   // In any component:
 *   const { toast } = useToast();
 *   toast.error('Codec não suportado');
 *   toast.success('Export concluído!');
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X, AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────

export type ToastVariant = 'error' | 'success' | 'warning' | 'info';

export interface Toast {
  id: string;
  variant: ToastVariant;
  title: string;
  message?: string;
  /** Auto-dismiss after N ms. 0 = sticky (manual dismiss only). Default: 5000 */
  duration?: number;
}

interface ToastContextType {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, 'id'>) => string;
  removeToast: (id: string) => void;
}

// ─── Context ──────────────────────────────────────────────────────────────────

const ToastContext = createContext<ToastContextType | null>(null);

// ─── Provider ─────────────────────────────────────────────────────────────────

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const addToast = useCallback(
    (toast: Omit<Toast, 'id'>): string => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const duration = toast.duration ?? 5000;

      setToasts((prev) => {
        // Cap at 5 visible toasts — remove oldest if needed
        const capped = prev.length >= 5 ? prev.slice(1) : prev;
        return [...capped, { ...toast, id, duration }];
      });

      if (duration > 0) {
        const timer = setTimeout(() => removeToast(id), duration);
        timers.current.set(id, timer);
      }

      return id;
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast }}>
      {children}
      <ToastContainer />
    </ToastContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Returns a `toast` helper object with convenience methods:
 *   toast.error(title, message?, duration?)
 *   toast.success(title, message?, duration?)
 *   toast.warning(title, message?, duration?)
 *   toast.info(title, message?, duration?)
 */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within <ToastProvider>');
  }

  const { addToast, removeToast } = ctx;

  const toast = {
    error: (title: string, message?: string, duration = 7000) =>
      addToast({ variant: 'error', title, message, duration }),
    success: (title: string, message?: string, duration = 4000) =>
      addToast({ variant: 'success', title, message, duration }),
    warning: (title: string, message?: string, duration = 6000) =>
      addToast({ variant: 'warning', title, message, duration }),
    info: (title: string, message?: string, duration = 5000) =>
      addToast({ variant: 'info', title, message, duration }),
    dismiss: (id: string) => removeToast(id),
  };

  return { toast };
}

// ─── Toast Container ──────────────────────────────────────────────────────────

function ToastContainer() {
  const ctx = useContext(ToastContext);
  if (!ctx || ctx.toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notificações"
      style={{
        position: 'fixed',
        bottom: '1.5rem',
        right: '1.5rem',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: '0.6rem',
        maxWidth: '420px',
        width: '100%',
        pointerEvents: 'none',
      }}
    >
      {ctx.toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={ctx.removeToast} />
      ))}
    </div>
  );
}

// ─── Single Toast Item ────────────────────────────────────────────────────────

const VARIANT_STYLES: Record<ToastVariant, { bg: string; border: string; icon: React.ReactNode }> = {
  error: {
    bg: 'rgba(239,68,68,0.12)',
    border: '1px solid rgba(239,68,68,0.4)',
    icon: <AlertCircle size={16} style={{ color: '#f87171', flexShrink: 0 }} />,
  },
  success: {
    bg: 'rgba(34,197,94,0.12)',
    border: '1px solid rgba(34,197,94,0.4)',
    icon: <CheckCircle2 size={16} style={{ color: '#4ade80', flexShrink: 0 }} />,
  },
  warning: {
    bg: 'rgba(234,179,8,0.12)',
    border: '1px solid rgba(234,179,8,0.4)',
    icon: <AlertTriangle size={16} style={{ color: '#facc15', flexShrink: 0 }} />,
  },
  info: {
    bg: 'rgba(99,102,241,0.12)',
    border: '1px solid rgba(99,102,241,0.35)',
    icon: <Info size={16} style={{ color: '#818cf8', flexShrink: 0 }} />,
  },
};

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: (id: string) => void;
}) {
  const { bg, border, icon } = VARIANT_STYLES[toast.variant];

  return (
    <div
      role="alert"
      aria-live="assertive"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '0.6rem',
        padding: '0.75rem 1rem',
        borderRadius: '10px',
        background: bg,
        border,
        backdropFilter: 'blur(12px)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
        pointerEvents: 'all',
        animation: 'toast-in 0.22s cubic-bezier(0.34,1.56,0.64,1) both',
      }}
    >
      <span style={{ marginTop: '2px' }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontWeight: 600,
            fontSize: '0.8rem',
            color: 'var(--text-primary)',
            lineHeight: 1.3,
          }}
        >
          {toast.title}
        </div>
        {toast.message && (
          <div
            style={{
              fontSize: '0.73rem',
              color: 'var(--text-secondary)',
              marginTop: '0.25rem',
              lineHeight: 1.4,
              wordBreak: 'break-word',
            }}
          >
            {toast.message}
          </div>
        )}
      </div>
      <button
        aria-label="Fechar notificação"
        onClick={() => onDismiss(toast.id)}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: 'var(--text-muted)',
          padding: '2px',
          flexShrink: 0,
          marginTop: '1px',
          borderRadius: '4px',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <X size={13} />
      </button>
    </div>
  );
}
