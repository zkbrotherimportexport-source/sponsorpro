"use client";

import { useState } from "react";
import { CheckCircle2, AlertTriangle, RotateCcw, X } from "lucide-react";

export interface ToastAction {
  label: string;
  onClick: () => Promise<void> | void;
}

export interface ToastMessage {
  id: number;
  type: "success" | "error";
  text: string;
  action?: ToastAction;
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}) {
  const [runningId, setRunningId] = useState<number | null>(null);

  if (toasts.length === 0) return null;
  return (
    <div className="fixed right-4 bottom-20 z-50 flex max-w-md flex-col gap-2 sm:bottom-5">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg ${
            t.type === "success"
              ? "border-emerald-200 bg-white text-slate-800"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {t.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span className="flex-1 leading-snug">{t.text}</span>
          {t.action && (
            <button
              type="button"
              disabled={runningId === t.id}
              onClick={async () => {
                setRunningId(t.id);
                try {
                  await t.action?.onClick();
                  onDismiss(t.id);
                } finally {
                  setRunningId(null);
                }
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1a365d] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#13294b] disabled:opacity-60"
            >
              <RotateCcw className="h-3 w-3 text-[#d4af37]" />
              {runningId === t.id ? "Restoring..." : t.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="text-slate-400 hover:text-slate-600"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
