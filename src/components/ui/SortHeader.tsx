"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

interface SortHeaderProps {
  label: string;
  field: string;
  sortField: string;
  sortDir: "asc" | "desc";
  onSort: (field: string) => void;
  align?: "left" | "right";
}

export function SortHeader({
  label,
  field,
  sortField,
  sortDir,
  onSort,
  align = "left",
}: SortHeaderProps) {
  const active = sortField === field;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`group inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 transition hover:text-[#1a365d] ${
        align === "right" ? "justify-end w-full" : ""
      }`}
    >
      <span>{label}</span>
      {active ? (
        sortDir === "asc" ? (
          <ArrowUp className="h-3.5 w-3.5 text-[#1a365d]" />
        ) : (
          <ArrowDown className="h-3.5 w-3.5 text-[#1a365d]" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-35 transition group-hover:opacity-80" />
      )}
    </button>
  );
}
