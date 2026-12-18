"use client";

import { useState } from "react";
import { ArchiveRestore, RotateCcw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "./ConfirmDialog";
import { Modal } from "./Modal";
import { formatDateTime } from "@/lib/utils";

export interface DeletedArchiveItem {
  id: string;
  title: string;
  subtitle: string;
  deletedAt?: string;
}

interface DeletedArchiveModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  emptyLabel?: string;
  items: DeletedArchiveItem[];
  onRestore: (item: DeletedArchiveItem) => Promise<void>;
  onPermanentDelete?: (item: DeletedArchiveItem) => Promise<void>;
  canPermanentDelete?: boolean;
}

export function DeletedArchiveModal({
  open,
  onClose,
  title,
  subtitle = "Restore accidentally removed records back to your live register, or permanently purge them.",
  emptyLabel = "No recently deleted records in this section.",
  items,
  onRestore,
  onPermanentDelete,
  canPermanentDelete = false,
}: DeletedArchiveModalProps) {
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<DeletedArchiveItem | null>(null);
  const [purging, setPurging] = useState(false);

  const handleRestore = async (item: DeletedArchiveItem) => {
    setRestoringId(item.id);
    try {
      await onRestore(item);
    } finally {
      setRestoringId(null);
    }
  };

  const confirmPurge = async () => {
    if (!purgeTarget || !onPermanentDelete) return;
    setPurging(true);
    try {
      await onPermanentDelete(purgeTarget);
      setPurgeTarget(null);
    } finally {
      setPurging(false);
    }
  };

  return (
    <>
      <Modal open={open} onClose={onClose} size="lg" title={title} subtitle={subtitle}>
        {items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center">
            <ArchiveRestore className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2.5 text-sm font-semibold text-slate-700">{emptyLabel}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900">
                    {item.title}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">{item.subtitle}</div>
                  {item.deletedAt && (
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      Deleted {formatDateTime(item.deletedAt)}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={restoringId === item.id}
                    onClick={() => void handleRestore(item)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1a365d] px-3 text-xs font-semibold text-white transition hover:bg-[#13294b] disabled:opacity-60"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[#d4af37]" />
                    {restoringId === item.id ? "Restoring..." : "Restore"}
                  </button>
                  {canPermanentDelete && onPermanentDelete && (
                    <button
                      type="button"
                      onClick={() => setPurgeTarget(item)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Forever
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(purgeTarget)}
        onClose={() => setPurgeTarget(null)}
        onConfirm={confirmPurge}
        busy={purging}
        title={`Permanently Delete · ${purgeTarget?.title || ""}`}
        description={`You are about to permanently remove "${purgeTarget?.title || ""}" from Recently Deleted.`}
        doubleConfirmNote="PERMANENT DELETE: This completely erases the record and cannot be undone or restored afterward."
        confirmLabel="Delete Forever"
      />
    </>
  );
}
