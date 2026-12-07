import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  title: string;
  detail?: string;
}

interface ToastViewportProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastViewport: React.FC<ToastViewportProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const tone =
            toast.type === 'success'
              ? 'border-[#00B887]/45 bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-[#F1F5FB]'
              : toast.type === 'warning'
                ? 'border-[#F59E0B]/50 bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-[#F1F5FB]'
                : toast.type === 'error'
                  ? 'border-[#EF4444]/50 bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-[#F1F5FB]'
                  : 'border-[#3478F6]/40 bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-[#F1F5FB]';

          return (
            <motion.div
              key={toast.id}
              role="status"
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.16 }}
              className={`pointer-events-auto rounded-xl border p-3.5 shadow-xl flex items-start gap-3 ${tone}`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#00B887] shrink-0 mt-0.5" />
              ) : toast.type === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              ) : toast.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-[#3478F6] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#071426] dark:text-[#F1F5FB]">
                  {toast.title}
                </p>
                {toast.detail && (
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5 break-words">
                    {toast.detail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
