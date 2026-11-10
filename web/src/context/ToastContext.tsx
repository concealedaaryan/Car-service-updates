import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info } from '../components/icons';
import { Toaster, toast as sonner } from 'sonner';

type ToastKind = 'success' | 'error' | 'info';

interface ToastContextValue {
  toast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DURATION_MS: Record<ToastKind, number> = {
  success: 3500,
  info: 3500,
  error: 6000, // errors are worth reading twice
};

/**
 * Toasts are rendered by Sonner (stacking, swipe-to-dismiss, pause on hover).
 * `useToast()` keeps the app's two-argument API so pages don't care.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const value = useMemo<ToastContextValue>(
    () => ({
      toast: (message, kind = 'success') => {
        const options = { duration: DURATION_MS[kind] };
        if (kind === 'error') sonner.error(message, options);
        else if (kind === 'info') sonner.info(message, options);
        else sonner.success(message, options);
      },
    }),
    [],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toaster
        theme="light"
        position="bottom-center"
        offset={100}
        mobileOffset={100}
        visibleToasts={3}
        closeButton
        toastOptions={{
          className: 'toast-material',
        }}
        icons={{
          success: <CheckCircle2 size={18} />,
          error: <AlertTriangle size={18} />,
          info: <Info size={18} />,
        }}
      />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
