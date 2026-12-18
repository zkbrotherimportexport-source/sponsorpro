"use client";

import { cn } from "@/lib/utils";

type BadgeTone =
  | "navy"
  | "gold"
  | "emerald"
  | "amber"
  | "rose"
  | "sky"
  | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  navy: "bg-[#1a365d]/10 text-[#1a365d] border-[#1a365d]/20",
  gold: "bg-amber-50 text-amber-800 border-amber-300",
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  amber: "bg-orange-50 text-orange-700 border-orange-200",
  rose: "bg-rose-50 text-rose-700 border-rose-200",
  sky: "bg-sky-50 text-sky-700 border-sky-200",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  navy: "bg-[#1a365d]",
  gold: "bg-[#d4af37]",
  emerald: "bg-emerald-500",
  amber: "bg-orange-500",
  rose: "bg-rose-500",
  sky: "bg-sky-500",
  slate: "bg-slate-400",
};

export function StatusBadge({
  label,
  tone,
  dot = true,
  className,
}: {
  label: string;
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
}) {
  const resolved = tone || inferTone(label);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE_CLASSES[resolved],
        className
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", DOT_CLASSES[resolved])} />}
      {label}
    </span>
  );
}

export function inferTone(status: string): BadgeTone {
  const s = status.toLowerCase();
  if (
    s.includes("unpaid") ||
    s.includes("expiring") ||
    s.includes("review") ||
    s.includes("pending") ||
    s.includes("30d") ||
    s.includes("60d") ||
    s.includes("priority")
  ) {
    return "amber";
  }
  if (
    s.includes("active") ||
    s.includes("approved") ||
    s.includes("restore") ||
    s.includes("used") ||
    s.includes("verified") ||
    s.includes("sent") ||
    (s.includes("paid") && !s.includes("unpaid")) ||
    s.includes("safe")
  ) {
    return "emerald";
  }
  if (
    s.includes("expired") ||
    s.includes("rejected") ||
    s.includes("failed") ||
    s.includes("suspended") ||
    s.includes("7d") ||
    s.includes("critical")
  ) {
    return "rose";
  }
  if (
    s.includes("assigned") ||
    s.includes("submitted") ||
    s.includes("available") ||
    s.includes("waived") ||
    s.includes("90d") ||
    s.includes("acknowledged")
  ) {
    return "sky";
  }
  if (s.includes("admin") || s.includes("defined")) {
    return "navy";
  }
  if (s.includes("manager") || s.includes("gold")) {
    return "gold";
  }
  return "slate";
}
