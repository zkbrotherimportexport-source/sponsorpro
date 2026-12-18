import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWorkerRestoreFields,
  getDoubleConfirmStepMeta,
  isZahoorKhanRecord,
  resolveRestoredApplicationStage,
  resolveRestoredCosStatus,
  shouldAutoRestoreZahoorKhan,
} from "./delete-recovery";

test("shouldAutoRestoreZahoorKhan triggers once when archived and not yet flagged restored", () => {
  assert.equal(
    isZahoorKhanRecord({
      employeeCode: "SP-UK-102",
      fullName: "Zahoor Khan",
      email: "zahoor.khan@company-staff.uk",
    }),
    true
  );

  assert.equal(
    shouldAutoRestoreZahoorKhan({
      employeeCode: "SP-UK-102",
      fullName: "Zahoor Khan",
      email: "zahoor.khan@company-staff.uk",
      archived: true,
      zahoorRestored20261217: false,
    }),
    true
  );

  // Never auto-resurrects if user deletes again after restoration
  assert.equal(
    shouldAutoRestoreZahoorKhan({
      employeeCode: "SP-UK-102",
      fullName: "Zahoor Khan",
      email: "zahoor.khan@company-staff.uk",
      archived: true,
      zahoorRestored20261217: true,
    }),
    false
  );

  assert.equal(
    shouldAutoRestoreZahoorKhan({
      employeeCode: "SP-UK-101",
      fullName: "Ijaz Ahmed",
      email: "ijaz.ahmed@company-staff.uk",
      archived: true,
      zahoorRestored20261217: false,
    }),
    false
  );
});

test("buildWorkerRestoreFields re-links archived CoS or fallback CoS match cleanly", () => {
  const fields = buildWorkerRestoreFields({
    worker: {
      archivedCosNumber: "C5591A284",
      archivedCosId: "cos-zahoor-1",
    },
    actorUid: "u1",
    actorName: "info",
    now: "2026-12-17T18:00:00.000Z",
  });
  assert.equal(fields.archived, false);
  assert.equal(fields.cosNumber, "C5591A284");
  assert.equal(fields.cosId, "cos-zahoor-1");

  const fallback = buildWorkerRestoreFields({
    worker: { cosNumber: "", cosId: "" },
    matchedCos: { id: "cos-99", cosNumber: "C5591A284" },
    actorUid: "u1",
    actorName: "info",
    now: "2026-12-17T18:00:00.000Z",
  });
  assert.equal(fallback.cosNumber, "C5591A284");
  assert.equal(fallback.cosId, "cos-99");
});

test("resolveRestoredCosStatus and resolveRestoredApplicationStage restore prior non-withdrawn states", () => {
  assert.equal(resolveRestoredCosStatus("Assigned", true), "Assigned");
  assert.equal(resolveRestoredCosStatus("Withdrawn", true), "Assigned");
  assert.equal(resolveRestoredCosStatus("Withdrawn", false), "Available");
  assert.equal(resolveRestoredApplicationStage("Submitted to UKVI"), "Submitted to UKVI");
  assert.equal(resolveRestoredApplicationStage("Withdrawn"), "Draft");
});

test("getDoubleConfirmStepMeta returns 2-stage delete warning metadata", () => {
  const s1 = getDoubleConfirmStepMeta(1, "Delete Worker");
  const s2 = getDoubleConfirmStepMeta(2, "Delete Worker");
  assert.equal(s1.badge, "Warning 1 of 2");
  assert.equal(s1.buttonLabel, "Continue to Final Warning");
  assert.equal(s2.badge, "Final Warning 2 of 2");
  assert.equal(s2.buttonLabel, "Delete Worker");
});
