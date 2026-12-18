"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { getDoubleConfirmStepMeta } from "@/lib/delete-recovery";
import { Modal } from "./Modal";

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
  tone?: "danger" | "primary";
  requireDoubleConfirm?: boolean;
  doubleConfirmNote?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  busy = false,
  tone = "danger",
  requireDoubleConfirm,
  doubleConfirmNote,
}: ConfirmDialogProps) {
  const twoStep = requireDoubleConfirm ?? tone === "danger";
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    if (open) {
      setStep(1);
    }
  }, [open]);

  const meta = getDoubleConfirmStepMeta(step, confirmLabel);

  return (
    <Modal open={open} onClose={onClose} size="md" title={title}>
      <div className="space-y-4">
        {twoStep && (
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                step === 1
                  ? "bg-amber-100 text-amber-900"
                  : "bg-rose-100 text-rose-800"
              }`}
            >
              {step === 1 ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              {meta.badge}
            </span>
            <span className="text-[11px] font-medium text-slate-500">
              {meta.headline}
            </span>
          </div>
        )}

        <div
          className={`flex items-start gap-3 rounded-xl border p-3.5 ${
            twoStep && step === 2
              ? "border-rose-300 bg-rose-50"
              : "border-slate-200 bg-slate-50"
          }`}
        >
          <div
            className={`rounded-lg p-2 ${
              tone === "danger"
                ? "bg-rose-100 text-rose-600"
                : "bg-[#1a365d]/10 text-[#1a365d]"
            }`}
          >
            {twoStep && step === 2 ? (
              <ShieldAlert className="h-4.5 w-4.5" />
            ) : (
              <AlertTriangle className="h-4.5 w-4.5" />
            )}
          </div>
          <div className="space-y-1.5">
            <p className="text-xs leading-relaxed text-slate-700 sm:text-sm">
              {description}
            </p>
            {twoStep && step === 2 && (
              <p className="text-xs font-semibold leading-relaxed text-rose-800">
                {doubleConfirmNote ||
                  "Second confirmation required: click the button below again to finish deleting this record."}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Cancel
          </button>

          {twoStep && step === 2 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(1)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Back
            </button>
          )}

          {twoStep && step === 1 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(2)}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
            >
              {meta.buttonLabel}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onConfirm()}
              className={`rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-60 ${
                tone === "danger"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-[#1a365d] hover:bg-[#13294b]"
              }`}
            >
              {busy ? "Processing..." : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
