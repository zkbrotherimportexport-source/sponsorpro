import test from "node:test";
import assert from "node:assert/strict";
import {
  computeNextAuditClearCutoff,
  partitionAuditLogsByCutoff,
  selectAlertsForClear,
} from "./log-utils";
import type { AlertRecord, AuditLog } from "@/types";

const sampleAlerts: AlertRecord[] = [
  {
    id: "a1",
    workerId: "w1",
    workerName: "Ijaz Ahmed",
    recipientEmail: "ijaz@example.com",
    ccEmail: "",
    threshold: "30d",
    daysRemaining: 25,
    subject: "Reminder 1",
    messagePreview: "Preview",
    channel: "Email",
    status: "Acknowledged",
    messageId: "m1",
    errorMessage: "",
    sentBy: "u1",
    sentByName: "Admin",
    read: true,
    createdAt: "2026-10-01T10:00:00.000Z",
  },
  {
    id: "a2",
    workerId: "w2",
    workerName: "Zahoor Khan",
    recipientEmail: "zahoor@example.com",
    ccEmail: "",
    threshold: "7d",
    daysRemaining: 5,
    subject: "Reminder 2",
    messagePreview: "Preview 2",
    channel: "Email",
    status: "Failed",
    messageId: "",
    errorMessage: "SMTP rejected",
    sentBy: "u1",
    sentByName: "Admin",
    read: false,
    createdAt: "2026-10-02T10:00:00.000Z",
  },
  {
    id: "a3",
    workerId: "w3",
    workerName: "Zul Kashif",
    recipientEmail: "zul@example.com",
    ccEmail: "",
    threshold: "manual",
    daysRemaining: null,
    subject: "Manual Notice",
    messagePreview: "Preview 3",
    channel: "Email",
    status: "Sent",
    messageId: "m3",
    errorMessage: "",
    sentBy: "u1",
    sentByName: "Admin",
    read: false,
    createdAt: "2026-10-03T10:00:00.000Z",
  },
];

const sampleLogs: AuditLog[] = [
  {
    id: "l1",
    actorUid: "u1",
    actorName: "Admin",
    actorEmail: "admin@example.com",
    actorRole: "Admin",
    action: "CREATE",
    entityType: "Worker",
    entityId: "w1",
    entityName: "Ijaz Ahmed",
    details: "Created worker",
    createdAt: "2026-10-01T10:00:00.000Z",
  },
  {
    id: "l2",
    actorUid: "u1",
    actorName: "Admin",
    actorEmail: "admin@example.com",
    actorRole: "Admin",
    action: "UPDATE",
    entityType: "CoS",
    entityId: "c1",
    entityName: "C5572D962",
    details: "Updated CoS",
    createdAt: "2026-10-05T10:00:00.000Z",
  },
];

test("selectAlertsForClear filters read, failed, and all scopes accurately", () => {
  assert.deepEqual(
    selectAlertsForClear(sampleAlerts, "read").map((a) => a.id),
    ["a1"]
  );
  assert.deepEqual(
    selectAlertsForClear(sampleAlerts, "failed").map((a) => a.id),
    ["a2"]
  );
  assert.deepEqual(
    selectAlertsForClear(sampleAlerts, "all").map((a) => a.id),
    ["a1", "a2", "a3"]
  );
});

test("partitionAuditLogsByCutoff hides archived logs unless includeArchived is true", () => {
  const cutoff = "2026-10-03T00:00:00.000Z";
  const hidden = partitionAuditLogsByCutoff(sampleLogs, cutoff, false);
  assert.equal(hidden.archivedCount, 1);
  assert.deepEqual(
    hidden.visible.map((l) => l.id),
    ["l2"]
  );

  const shown = partitionAuditLogsByCutoff(sampleLogs, cutoff, true);
  assert.equal(shown.archivedCount, 1);
  assert.deepEqual(
    shown.visible.map((l) => l.id),
    ["l1", "l2"]
  );
});

test("computeNextAuditClearCutoff produces a cutoff strictly after every displayed log", () => {
  const nowMs = Date.parse("2026-10-02T00:00:00.000Z");
  const cutoff = computeNextAuditClearCutoff(sampleLogs, nowMs);
  assert.ok(Date.parse(cutoff) > Date.parse("2026-10-05T10:00:00.000Z"));
  const res = partitionAuditLogsByCutoff(sampleLogs, cutoff, false);
  assert.equal(res.visible.length, 0);
  assert.equal(res.archivedCount, 2);
});
