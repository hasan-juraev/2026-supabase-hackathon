"use client";

export interface Toast {
  id: number;
  title: string;
  body?: string;
  tone: "success" | "warning" | "info";
}

const TONE: Record<Toast["tone"], string> = {
  success: "border-emerald-300 bg-emerald-50 text-emerald-950",
  warning: "border-amber-300 bg-amber-50 text-amber-950",
  info: "border-slate-300 bg-white text-slate-900",
};

const DOT: Record<Toast["tone"], string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  info: "bg-slate-400",
};

export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onDismiss(t.id)}
          className={`pointer-events-auto w-full max-w-sm rounded-xl border px-4 py-3 text-left shadow-lg ${TONE[t.tone]}`}
        >
          <div className="flex items-start gap-3">
            <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[t.tone]} animate-pulse`} />
            <div>
              <p className="font-semibold">{t.title}</p>
              {t.body && <p className="mt-0.5 text-sm opacity-80">{t.body}</p>}
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}
