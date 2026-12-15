"use client";

import { AlertTriangle } from "lucide-react";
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
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onClose} size="md" title={title}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div
            className={`rounded-lg p-2 ${
              tone === "danger"
                ? "bg-rose-100 text-rose-600"
                : "bg-[#1a365d]/10 text-[#1a365d]"
            }`}
          >
            <AlertTriangle className="h-4.5 w-4.5" />
          </div>
          <p className="text-xs leading-relaxed text-slate-700 sm:text-sm">
            {description}
          </p>
        </div>

        <div className="flex justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Cancel
          </button>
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
        </div>
      </div>
    </Modal>
  );
}
