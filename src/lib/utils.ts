import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getDaysUntilExpiry(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate()
  );
  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

export type ExpiryBucket = "expired" | "7d" | "30d" | "60d" | "90d" | "safe" | "none";

export function getExpiryBucket(dateStr?: string | null): ExpiryBucket {
  const days = getDaysUntilExpiry(dateStr);
  if (days === null) return "none";
  if (days < 0) return "expired";
  if (days <= 7) return "7d";
  if (days <= 30) return "30d";
  if (days <= 60) return "60d";
  if (days <= 90) return "90d";
  return "safe";
}

export function getReminderMilestone(days: number | null): "7d" | "30d" | "60d" | "90d" | "expired" | null {
  if (days === null) return null;
  if (days < 0) return "expired";
  if (days <= 7) return "7d";
  if (days <= 30) return "30d";
  if (days <= 60) return "60d";
  if (days <= 90) return "90d";
  return null;
}

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatCurrencyGbp(amount?: number | null): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return "£0";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** idx).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function getFriendlyErrorMessage(
  err: unknown,
  fallback = "Unable to complete request."
): string {
  const code = (err as { code?: string })?.code || "";
  const raw = err instanceof Error ? err.message : String(err || "");
  const lower = raw.toLowerCase();
  if (
    code === "permission-denied" ||
    lower.includes("insufficient permissions") ||
    lower.includes("permission-denied")
  ) {
    return "Permission denied by server access rules. If your team account is currently set to Staff, promote it to Admin under Settings → Team & Access (from the Admin owner login) and click Retry Sync.";
  }
  return raw || fallback;
}

export function deriveVisaStatus(
  visaExpiry: string,
  currentStatus?: string
): "Active" | "Expiring Soon" | "Expired" | "Pending Renewal" | "Suspended" {
  if (currentStatus === "Suspended" || currentStatus === "Pending Renewal") {
    return currentStatus;
  }
  const days = getDaysUntilExpiry(visaExpiry);
  if (days === null) return "Active";
  if (days < 0) return "Expired";
  if (days <= 90) return "Expiring Soon";
  return "Active";
}
