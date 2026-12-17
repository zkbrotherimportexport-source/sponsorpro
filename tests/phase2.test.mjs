import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function listFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      files.push(...listFiles(full));
    } else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) {
      files.push(full);
    }
  }
  return files;
}

test("Security: no secret Brevo or Admin keys exposed in src/", () => {
  const srcFiles = listFiles(path.join(ROOT, "src"));
  for (const f of srcFiles) {
    const content = fs.readFileSync(f, "utf8");
    assert.equal(
      content.includes("xkeysib-"),
      false,
      `Hardcoded Brevo API key found in ${f}`
    );
    assert.equal(
      content.includes("xsmtpsib-"),
      false,
      `Hardcoded Brevo SMTP key found in ${f}`
    );
  }
});

test("Firestore Rules: all required collections and RBAC guards are enforced", () => {
  const rules = readUtf8("firestore.rules");
  const requiredMatches = [
    "match /metadata/bootstrap",
    "match /users/{uid}",
    "match /workers/{workerId}",
    "match /documents/{docId}",
    "match /cosAllocations/{cosId}",
    "match /applications/{appId}",
    "match /alerts/{alertId}",
    "match /auditLogs/{logId}",
    "match /settings/{settingId}",
    "isActiveUser()",
    "isManagerOrAdmin()",
    "isAdmin()",
    "request.resource.data.actorUid == request.auth.uid",
    "allow update, delete: if false;",
    "!(request.resource.data.status in ['Approved', 'Rejected'])",
  ];
  for (const snippet of requiredMatches) {
    assert.ok(
      rules.includes(snippet),
      `Expected security rule snippet missing: ${snippet}`
    );
  }
});

test("Firestore Service: duplicate checks, ownership, and cascade helpers present", () => {
  const svc = readUtf8("src/lib/firebase/firestore-service.ts");
  for (const fn of [
    "assertNoDuplicateWorker",
    "assertValidCosAndQuota",
    "assertNoDuplicateApplication",
    "writeAuditLog",
    "updateOwnUserProfile",
    "createOrBootstrapUserProfile",
    "createWorker",
    "updateWorker",
    "deleteWorker",
    "createCosAllocation",
    "updateCosAllocation",
    "recordCosPayment",
    "deleteCosAllocation",
    "createApplication",
    "updateApplication",
    "subscribeCollection",
  ]) {
    assert.ok(svc.includes(fn), `Missing Firestore service function: ${fn}`);
  }
});

test("Auth Security: self-registration and login-page reset removed", () => {
  const authScreen = readUtf8("src/components/auth/AuthScreen.tsx");
  const authCtx = readUtf8("src/context/AuthContext.tsx");
  assert.equal(authScreen.includes("Create Account"), false);
  assert.equal(authScreen.includes("Send Password Reset Link"), false);
  assert.equal(authCtx.includes("createUserWithEmailAndPassword"), false);
});

test("White-label UI: no Firebase/Firestore/Brevo/Cloudinary names in visible UI copy", () => {
  const uiFiles = [
    "src/components/auth/AuthScreen.tsx",
    "src/components/layout/AppShell.tsx",
    "src/components/dashboard/DashboardView.tsx",
    "src/components/workers/WorkersView.tsx",
    "src/components/workers/WorkerFormModal.tsx",
    "src/components/workers/WorkerProfileDrawer.tsx",
    "src/components/cos/CosView.tsx",
    "src/components/cos/CosPaymentModal.tsx",
    "src/components/applications/ApplicationsView.tsx",
    "src/components/reports/ReportsView.tsx",
    "src/components/alerts/AlertsView.tsx",
    "src/components/settings/SettingsView.tsx",
  ];
  for (const rel of uiFiles) {
    const content = readUtf8(rel);
    const nonImportLines = content
      .split(/\r?\n/)
      .filter(
        (line) =>
          !line.trim().startsWith("import ") &&
          !line.includes("from \"@/") &&
          !line.includes("uploadToCloudinary")
      )
      .join("\n");
    for (const forbidden of ["Firebase", "Firestore", "Brevo", "Cloudinary", "sponsorpro-eba73", "firestore.rules"]) {
      assert.equal(
        nonImportLines.includes(forbidden),
        false,
        `Forbidden platform label "${forbidden}" found in ${rel}`
      );
    }
  }
});

test("Worker entry & bootstrap: two-phase Admin bootstrap and non-silent worker save", () => {
  const svc = readUtf8("src/lib/firebase/firestore-service.ts");
  const workersView = readUtf8("src/components/workers/WorkersView.tsx");
  const formModal = readUtf8("src/components/workers/WorkerFormModal.tsx");
  assert.ok(svc.includes("userBatch.commit()"));
  assert.ok(svc.includes("settingsBatch.commit()"));
  assert.equal(workersView.includes("if (!actor) return;"), false);
  assert.ok(formModal.includes("errorRef"));
});

test("Cross-module sync: Workers <-> CoS <-> Applications integration & zero silent actor guards", () => {
  const svc = readUtf8("src/lib/firebase/firestore-service.ts");
  const appsView = readUtf8("src/components/applications/ApplicationsView.tsx");
  const formModal = readUtf8("src/components/workers/WorkerFormModal.tsx");
  assert.ok(svc.includes("syncWorkerCosInBatch"));
  assert.ok(svc.includes("workerUpdates?.newVisaExpiry"));
  assert.ok(appsView.includes("newVisaExpiry"));
  assert.ok(formModal.includes("worker-cos-suggestions"));

  const componentFiles = listFiles(path.join(ROOT, "src", "components"));
  for (const file of componentFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(
      /if\s*\(\s*!actor[^)]*\)\s*return\s*;/.test(content),
      false,
      `Silent actor guard found in ${file}`
    );
  }
});

test("Firebase Rules live check: unauthenticated Firestore read returns 403", async () => {
  const res = await fetch(
    "https://firestore.googleapis.com/v1/projects/sponsorpro-eba73/databases/(default)/documents/workers"
  );
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error?.status, "PERMISSION_DENIED");
});
