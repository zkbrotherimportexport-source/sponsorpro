import type { AlertRecord, AuditLog } from "@/types";

export type AlertClearScope = "read" | "failed" | "all";

export function selectAlertsForClear(
  alerts: AlertRecord[],
  scope: AlertClearScope
): AlertRecord[] {
  if (scope === "all") return alerts;
  if (scope === "read") return alerts.filter((a) => Boolean(a.read));
  return alerts.filter((a) => a.status === "Failed");
}

export function partitionAuditLogsByCutoff(
  logs: AuditLog[],
  clearedBefore?: string,
  includeArchived = false
): {
  visible: AuditLog[];
  archivedCount: number;
} {
  if (!clearedBefore) {
    return { visible: logs, archivedCount: 0 };
  }
  const cutoffMs = Date.parse(clearedBefore);
  if (!Number.isFinite(cutoffMs)) {
    return { visible: logs, archivedCount: 0 };
  }

  let archivedCount = 0;
  const recent: AuditLog[] = [];
  for (const log of logs) {
    const logMs = Date.parse(log.createdAt);
    if (Number.isFinite(logMs) && logMs <= cutoffMs) {
      archivedCount += 1;
    } else {
      recent.push(log);
    }
  }

  return {
    visible: includeArchived ? logs : recent,
    archivedCount,
  };
}

export function computeNextAuditClearCutoff(
  logs: AuditLog[],
  nowMs = Date.now()
): string {
  let maxMs = nowMs;
  for (const log of logs) {
    const ms = Date.parse(log.createdAt);
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
    }
  }
  return new Date(maxMs + 1).toISOString();
}
