"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  CloudUpload,
  Edit3,
  ExternalLink,
  FileText,
  Mail,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import type { ToastAction } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { DOCUMENT_TYPES } from "@/lib/constants";
import { uploadToCloudinary, validateDocumentFile } from "@/lib/cloudinary/client";
import {
  deleteWorkerDocument,
  restoreWorkerDocument,
  saveAlertLog,
  saveWorkerDocument,
  updateWorker,
  updateWorkerDocument,
  writeAuditLog,
} from "@/lib/firebase/firestore-service";
import {
  formatBytes,
  formatCurrencyGbp,
  formatDate,
  formatDateTime,
  getDaysUntilExpiry,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type { DocumentType, Worker, WorkerDocument } from "@/types";

interface WorkerProfileDrawerProps {
  worker: Worker | null;
  onClose: () => void;
  onToast: (type: "success" | "error", text: string, action?: ToastAction) => void;
  onEditWorker?: (worker: Worker) => void;
  onDeleteWorker?: (worker: Worker) => void;
}

export function WorkerProfileDrawer({
  worker,
  onClose,
  onToast,
  onEditWorker,
  onDeleteWorker,
}: WorkerProfileDrawerProps) {
  const { actor, permissions, permissionError, getIdToken } = useAuth();
  const { documents, applications, alerts, integrationSettings, orgSettings, syncError } = useData();
  const [tab, setTab] = useState<"overview" | "documents" | "apps" | "alerts">("overview");
  const [docType, setDocType] = useState<DocumentType>("Passport");
  const [docExpiry, setDocExpiry] = useState("");
  const [docNotes, setDocNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [previewDoc, setPreviewDoc] = useState<WorkerDocument | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<WorkerDocument | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  if (!worker) return null;

  const workerDocs = documents.filter((d) => d.workerId === worker.id);
  const workerApps = applications.filter((a) => a.workerId === worker.id);
  const workerAlerts = alerts.filter((a) => a.workerId === worker.id);
  const daysLeft = getDaysUntilExpiry(worker.visaExpiry);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) {
      onToast(
        "error",
        permissionError || syncError || "Account sync is required before uploading documents."
      );
      return;
    }
    if (!selectedFile) return;

    const validationErr = validateDocumentFile(selectedFile);
    if (validationErr) {
      onToast("error", validationErr);
      return;
    }

    setUploading(true);
    setUploadPct(10);
    try {
      const token = (await getIdToken()) || undefined;
      const uploaded = await uploadToCloudinary({
        file: selectedFile,
        cloudName: integrationSettings.cloudinaryCloudName,
        uploadPreset: integrationSettings.cloudinaryUploadPreset,
        folder: `${integrationSettings.cloudinaryFolder || "sponsorpro/documents"}/${worker.employeeCode}`,
        authToken: token,
        onProgress: setUploadPct,
      });

      await saveWorkerDocument(
        {
          workerId: worker.id,
          workerName: worker.fullName,
          docType,
          fileName: selectedFile.name,
          publicId: uploaded.publicId,
          secureUrl: uploaded.secureUrl,
          format: uploaded.format,
          bytes: uploaded.bytes,
          resourceType: uploaded.resourceType,
          expiryDate: docExpiry,
          verified: false,
          notes: docNotes,
        },
        actor
      );

      setSelectedFile(null);
      setDocExpiry("");
      setDocNotes("");
      setUploadPct(0);
      onToast("success", `${docType} uploaded securely to vault & synced.`);
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : "Document upload failed."
      );
    } finally {
      setUploading(false);
    }
  };

  const handleToggleVerify = async (d: WorkerDocument) => {
    if (!actor) {
      onToast(
        "error",
        permissionError || syncError || "Account sync is required before verifying documents."
      );
      return;
    }
    try {
      await updateWorkerDocument(d.id, { verified: !d.verified }, actor);
      onToast("success", d.verified ? "Document marked unverified." : "Document verified.");
    } catch (err) {
      onToast("error", getFriendlyErrorMessage(err, "Unable to update verification status."));
    }
  };

  const confirmDeleteDoc = async () => {
    if (!actor) {
      onToast(
        "error",
        permissionError || syncError || "Account sync is required before deleting documents."
      );
      return;
    }
    if (!permissions.canDeleteDocuments || !deleteDocTarget) return;
    const target = deleteDocTarget;
    const label = `${target.docType} (${target.fileName})`;
    setDeletingDoc(true);
    try {
      await deleteWorkerDocument(target.id, label, actor);
      setDeleteDocTarget(null);
      onToast("success", `Deleted ${target.fileName}.`, {
        label: "Undo",
        onClick: async () => {
          try {
            await restoreWorkerDocument(target.id, label, actor);
            onToast("success", `Restored ${target.fileName}.`);
          } catch (err) {
            onToast("error", getFriendlyErrorMessage(err, "Unable to restore document."));
          }
        },
      });
    } catch (err) {
      onToast("error", getFriendlyErrorMessage(err, "Unable to delete document."));
    } finally {
      setDeletingDoc(false);
    }
  };

  const handleSendExpiryAlert = async () => {
    if (!actor) {
      onToast(
        "error",
        permissionError || syncError || "Account sync is required before sending alerts."
      );
      return;
    }
    if (!permissions.canDispatchAlerts) return;
    setSendingEmail(true);
    try {
      const token = await getIdToken();
      const d = daysLeft ?? 0;
      const threshold =
        d < 0 ? "expired" : d <= 7 ? "7d" : d <= 30 ? "30d" : d <= 60 ? "60d" : "90d";

      const res = await fetch("/api/brevo/reminders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ccEmail: integrationSettings.brevoComplianceCcEmail || orgSettings.contactEmail,
          senderName: integrationSettings.brevoSenderName,
          senderEmail: integrationSettings.brevoSenderEmail,
          items: [
            {
              workerId: worker.id,
              workerName: worker.fullName,
              employeeCode: worker.employeeCode,
              email: worker.email,
              visaType: worker.visaType,
              visaNumber: worker.visaNumber,
              cosNumber: worker.cosNumber,
              visaExpiry: worker.visaExpiry,
              daysRemaining: d,
              threshold,
              branch: worker.branch,
              jobTitle: worker.jobTitle,
            },
          ],
        }),
      });
      const json = await res.json();
      const result = json.results?.[0];
      if (!res.ok || !result?.ok) {
        throw new Error(result?.error || json.error || "Failed to send email alert.");
      }

      await saveAlertLog({
        workerId: worker.id,
        workerName: worker.fullName,
        recipientEmail: worker.email,
        ccEmail: integrationSettings.brevoComplianceCcEmail || "",
        threshold,
        daysRemaining: d,
        subject: result.subject,
        messagePreview: `Manual profile reminder sent (${d} days remaining).`,
        channel: "Email",
        status: "Sent",
        messageId: result.messageId,
        errorMessage: "",
        sentBy: actor.uid,
        sentByName: actor.name,
        read: false,
      });

      await updateWorker(
        worker.id,
        {
          fullName: worker.fullName,
          remindersSent: {
            ...(worker.remindersSent || {}),
            [threshold]: new Date().toISOString(),
          },
        },
        actor
      ).catch(() => {});

      await writeAuditLog(actor, {
        action: "DISPATCH_ALERT",
        entityType: "Alert",
        entityId: worker.id,
        entityName: worker.fullName,
        details: `Dispatched compliance alert to ${worker.email}`,
      });

      onToast("success", `Expiry reminder email sent to ${worker.email}.`);
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : "Failed to dispatch email alert."
      );
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(worker)}
        onClose={onClose}
        size="2xl"
        title={`${worker.fullName} · ${worker.employeeCode}`}
        subtitle={`${worker.jobTitle} (SOC ${worker.socCode}) · ${worker.branch}`}
      >
        {/* Top Action Strip */}
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge label={worker.visaStatus} />
            <StatusBadge
              label={
                daysLeft === null
                  ? "No Expiry"
                  : daysLeft < 0
                    ? `Expired ${Math.abs(daysLeft)}d ago`
                    : `${daysLeft} days remaining`
              }
              tone={
                daysLeft !== null && daysLeft <= 7
                  ? "rose"
                  : daysLeft !== null && daysLeft <= 60
                    ? "amber"
                    : "emerald"
              }
            />
            <StatusBadge
              label={worker.rightToWorkVerified ? "RTW Verified" : "RTW Pending"}
              tone={worker.rightToWorkVerified ? "emerald" : "rose"}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {permissions.canCreateEditWorkers && onEditWorker && (
              <button
                type="button"
                onClick={() => onEditWorker(worker)}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#1a365d]" />
                Edit Worker
              </button>
            )}
            {permissions.canDeleteWorkers && onDeleteWorker && (
              <button
                type="button"
                onClick={() => onDeleteWorker(worker)}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
            {permissions.canManageCos && (
              <Link
                href={`/cos?action=new&workerId=${worker.id}`}
                className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#1a365d] hover:bg-slate-100"
              >
                Assign CoS
              </Link>
            )}
            {permissions.canCreateApplications && (
              <Link
                href={`/applications?action=new&workerId=${worker.id}`}
                className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#1a365d] hover:bg-slate-100"
              >
                Start Application
              </Link>
            )}
            {permissions.canDispatchAlerts && (
              <button
                type="button"
                onClick={() => void handleSendExpiryAlert()}
                disabled={sendingEmail}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1a365d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13294b] disabled:opacity-60"
              >
                <Mail className="h-3.5 w-3.5 text-[#d4af37]" />
                {sendingEmail ? "Sending Alert..." : "Send Expiry Alert"}
              </button>
            )}
          </div>
        </div>

        {/* Profile Tabs */}
        <div className="mb-5 flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
          {[
            { id: "overview", label: "Overview" },
            { id: "documents", label: `Document Vault (${workerDocs.length})` },
            { id: "apps", label: `Applications (${workerApps.length})` },
            { id: "alerts", label: `Alerts (${workerAlerts.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-[#1a365d] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "overview" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {[
              ["Email", worker.email],
              ["Phone", worker.phone],
              ["Nationality", worker.nationality],
              ["Date of Birth", formatDate(worker.dateOfBirth)],
              ["Passport Number", worker.passportNumber],
              ["Passport Expiry", formatDate(worker.passportExpiry)],
              ["Visa Route", worker.visaType],
              ["Visa / BRP Ref", worker.visaNumber],
              ["Visa Issue / Expiry", `${formatDate(worker.visaIssueDate)} → ${formatDate(worker.visaExpiry)}`],
              ["Assigned CoS", worker.cosNumber || "Not assigned"],
              ["Department", worker.department],
              ["CoS Fees", formatCurrencyGbp(worker.salaryGbp)],
            ].map(([k, v]) => (
              <div
                key={k}
                className="rounded-xl border border-slate-200 bg-white p-3"
              >
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {k}
                </div>
                <div className="mt-1 font-semibold text-slate-900 break-words">
                  {v}
                </div>
              </div>
            ))}
            {worker.notes && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:col-span-2 lg:col-span-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Compliance Notes
                </div>
                <p className="mt-1 text-xs text-slate-700 leading-relaxed">
                  {worker.notes}
                </p>
              </div>
            )}
          </div>
        )}

        {tab === "documents" && (
          <div className="space-y-5">
            {/* Upload Box */}
            <form
              onSubmit={handleUpload}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
            >
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#1a365d]">
                  <CloudUpload className="h-4 w-4" />
                  Upload Compliance Document
                </div>
                {!integrationSettings.cloudinaryCloudName && (
                  <Link
                    href="/settings?tab=integrations"
                    className="text-[11px] font-semibold text-amber-700 underline"
                  >
                    Configure Storage in Settings →
                  </Link>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as DocumentType)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                >
                  {DOCUMENT_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={docExpiry}
                  onChange={(e) => setDocExpiry(e.target.value)}
                  aria-label="Document expiry date"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  placeholder="Optional reference / note"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) setSelectedFile(f);
                }}
                className="flex flex-col gap-3 rounded-xl border border-dashed border-slate-300 bg-white p-3.5 transition hover:border-[#1a365d]/50 sm:flex-row sm:items-center"
              >
                <div className="flex-1">
                  <input
                    id="vault-file-input"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#1a365d] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-[#13294b]"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    {selectedFile
                      ? `Selected: ${selectedFile.name} (${formatBytes(selectedFile.size)})`
                      : "Drag & drop or choose PDF, JPG, PNG, WEBP, DOC, DOCX (max 10 MB)"}
                  </p>
                  {uploading && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#1a365d] transition-all"
                        style={{ width: `${uploadPct}%` }}
                      />
                    </div>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={!selectedFile || uploading}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b] disabled:opacity-50"
                >
                  <CloudUpload className="h-3.5 w-3.5 text-[#d4af37]" />
                  {uploading ? `Uploading ${uploadPct}%` : "Upload Document"}
                </button>
              </div>
            </form>

            {/* Document List */}
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {workerDocs.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No documents uploaded for {worker.fullName} yet.
                </div>
              ) : (
                workerDocs.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="rounded-lg bg-slate-100 p-2 text-[#1a365d]">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {d.fileName}
                          </span>
                          <StatusBadge label={d.docType} tone="navy" dot={false} className="text-[10px]" />
                          <StatusBadge
                            label={d.verified ? "Verified" : "Unverified"}
                            tone={d.verified ? "emerald" : "amber"}
                            className="text-[10px]"
                          />
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatBytes(d.bytes)} · Uploaded {formatDateTime(d.uploadedAt)} by{" "}
                          {d.uploadedByName}
                          {d.expiryDate ? ` · Expires ${formatDate(d.expiryDate)}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(d)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Preview
                      </button>
                      <a
                        href={d.secureUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-[#1a365d] hover:bg-slate-50"
                      >
                        Open
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleToggleVerify(d)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                        title="Toggle Verification"
                      >
                        {d.verified ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <UserCheck className="h-3.5 w-3.5" />
                        )}
                        {d.verified ? "Verified" : "Verify"}
                      </button>
                      {permissions.canDeleteDocuments && (
                        <button
                          type="button"
                          onClick={() => setDeleteDocTarget(d)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete document"
                          aria-label={`Delete document ${d.fileName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "apps" && (
          <div className="space-y-3">
            {workerApps.length === 0 ? (
              <div className="rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                No visa applications linked to this worker.
              </div>
            ) : (
              workerApps.map((app) => (
                <div
                  key={app.id}
                  className="flex flex-col gap-2 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#1a365d]">
                        {app.referenceNumber}
                      </span>
                      <StatusBadge label={app.status} />
                      <StatusBadge label={app.priority} dot={false} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {app.applicationType} · {app.visaRoute} · Target:{" "}
                      {formatDate(app.targetDate)}
                    </p>
                  </div>
                  <Link
                    href="/applications"
                    className="text-xs font-semibold text-[#1a365d] hover:underline"
                  >
                    Manage in Applications →
                  </Link>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "alerts" && (
          <div className="space-y-3">
            {workerAlerts.length === 0 ? (
              <div className="rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                No alerts logged for this worker yet.
              </div>
            ) : (
              workerAlerts.map((al) => (
                <div
                  key={al.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{al.subject}</span>
                    <StatusBadge label={al.status} />
                  </div>
                  <p className="mt-1 text-slate-600">{al.messagePreview}</p>
                  <div className="mt-1.5 text-[11px] text-slate-400">
                    To: {al.recipientEmail} · {formatDateTime(al.createdAt)}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>

      {/* Document Lightbox Preview */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        size="xl"
        title={previewDoc?.fileName || "Document Preview"}
        subtitle={`${previewDoc?.docType || ""} · Stored securely in Document Vault`}
      >
        {previewDoc && (
          <div className="space-y-3">
            {["jpg", "jpeg", "png", "webp"].includes(previewDoc.format.toLowerCase()) ? (
              <img
                src={previewDoc.secureUrl}
                alt={previewDoc.fileName}
                className="mx-auto max-h-[65vh] rounded-xl border border-slate-200 object-contain"
              />
            ) : previewDoc.format.toLowerCase() === "pdf" &&
              previewDoc.secureUrl.includes("cloudinary.com") ? (
              <iframe
                src={previewDoc.secureUrl}
                title={previewDoc.fileName}
                className="h-[65vh] w-full rounded-xl border border-slate-200"
              />
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                <ShieldCheck className="mx-auto h-8 w-8 text-[#1a365d]" />
                <p className="mt-2 font-medium text-slate-800">
                  External / Document File Preview
                </p>
                <a
                  href={previewDoc.secureUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white"
                >
                  Open Document Link
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteDocTarget)}
        onClose={() => setDeleteDocTarget(null)}
        onConfirm={confirmDeleteDoc}
        busy={deletingDoc}
        title={`Delete Document · ${deleteDocTarget?.fileName || ""}`}
        description={`Removing "${deleteDocTarget?.fileName || ""}" (${deleteDocTarget?.docType || ""}) from ${worker.fullName}'s vault moves it to Recently Deleted. You can click Undo right after deleting.`}
        confirmLabel="Delete Document"
      />
    </>
  );
}
