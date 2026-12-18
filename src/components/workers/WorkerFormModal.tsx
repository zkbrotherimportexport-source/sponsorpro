"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import {
  BRANCHES,
  DEPARTMENTS,
  SOC_CODES,
  STANDARD_WORKER_SALARY_GBP,
  VISA_TYPES,
} from "@/lib/constants";
import { workerSchema } from "@/lib/schemas";
import { deriveVisaStatus, getFriendlyErrorMessage } from "@/lib/utils";
import type { CosAllocation, Worker, VisaStatus, VisaType } from "@/types";

interface WorkerFormModalProps {
  open: boolean;
  onClose: () => void;
  editingWorker?: Worker | null;
  cosAllocations?: CosAllocation[];
  onSave: (
    values: Omit<Worker, "id" | "createdAt" | "updatedAt" | "createdBy" | "remindersSent">
  ) => Promise<void>;
}

export function WorkerFormModal({
  open,
  onClose,
  editingWorker,
  cosAllocations = [],
  onSave,
}: WorkerFormModalProps) {
  const [employeeCode, setEmployeeCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [nationality, setNationality] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [passportNumber, setPassportNumber] = useState("");
  const [passportExpiry, setPassportExpiry] = useState("");
  const [visaType, setVisaType] = useState<VisaType>("Global Business Mobility");
  const [visaNumber, setVisaNumber] = useState("");
  const [visaStatus, setVisaStatus] = useState<VisaStatus>("Active");
  const [visaIssueDate, setVisaIssueDate] = useState("");
  const [visaExpiry, setVisaExpiry] = useState("");
  const [cosNumber, setCosNumber] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [socCode, setSocCode] = useState("1161");
  const [salaryGbp, setSalaryGbp] = useState(String(STANDARD_WORKER_SALARY_GBP));
  const [branch, setBranch] = useState(BRANCHES[0]);
  const [department, setDepartment] = useState(DEPARTMENTS[0]);
  const [rightToWorkVerified, setRightToWorkVerified] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  const showError = (message: string) => {
    setError(message);
    requestAnimationFrame(() => {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingWorker) {
      setEmployeeCode(editingWorker.employeeCode);
      setFullName(editingWorker.fullName);
      setEmail(editingWorker.email);
      setPhone(editingWorker.phone);
      setNationality(editingWorker.nationality);
      setDateOfBirth(editingWorker.dateOfBirth);
      setPassportNumber(editingWorker.passportNumber);
      setPassportExpiry(editingWorker.passportExpiry);
      setVisaType(
        editingWorker.visaType === ("Skilled Worker" as unknown)
          ? "Global Business Mobility"
          : editingWorker.visaType
      );
      setVisaNumber(editingWorker.visaNumber);
      setVisaStatus(
        editingWorker.visaStatus === "Pending Renewal" ||
          editingWorker.visaStatus === "Suspended"
          ? editingWorker.visaStatus
          : "Active"
      );
      setVisaIssueDate(editingWorker.visaIssueDate);
      setVisaExpiry(editingWorker.visaExpiry);
      setCosNumber(editingWorker.cosNumber);
      setJobTitle(editingWorker.jobTitle);
      setSocCode(editingWorker.socCode);
      setSalaryGbp(String(editingWorker.salaryGbp));
      setBranch(editingWorker.branch);
      setDepartment(editingWorker.department);
      setRightToWorkVerified(editingWorker.rightToWorkVerified);
      setNotes(editingWorker.notes || "");
    } else {
      const codeNum = Math.floor(110 + Math.random() * 880);
      setEmployeeCode(`SP-UK-${codeNum}`);
      setFullName("");
      setEmail("");
      setPhone("");
      setNationality("Pakistan");
      setDateOfBirth("1992-01-01");
      setPassportNumber("");
      setPassportExpiry("");
      setVisaType("Global Business Mobility");
      setVisaNumber("");
      setVisaStatus("Active");
      setVisaIssueDate(new Date().toISOString().slice(0, 10));
      setVisaExpiry("");
      setCosNumber("");
      setJobTitle("");
      setSocCode("1161");
      setSalaryGbp(String(STANDARD_WORKER_SALARY_GBP));
      setBranch(BRANCHES[0]);
      setDepartment(DEPARTMENTS[0]);
      setRightToWorkVerified(true);
      setNotes("");
    }
  }, [open, editingWorker]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = workerSchema.safeParse({
      employeeCode,
      fullName,
      email,
      phone,
      nationality,
      dateOfBirth,
      passportNumber,
      passportExpiry,
      visaType,
      visaNumber,
      visaStatus: deriveVisaStatus(visaExpiry, visaStatus),
      visaIssueDate,
      visaExpiry,
      cosNumber,
      cosId: editingWorker?.cosId || "",
      jobTitle,
      socCode,
      salaryGbp: Number(salaryGbp),
      branch,
      department,
      rightToWorkVerified,
      notes,
    });

    if (!parsed.success) {
      showError(parsed.error.issues[0]?.message || "Please check required fields.");
      return;
    }

    setSaving(true);
    try {
      await onSave(parsed.data);
      onClose();
    } catch (err) {
      showError(getFriendlyErrorMessage(err, "Failed to save worker."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editingWorker ? `Edit Worker · ${editingWorker.fullName}` : "Add Sponsored Worker"}
      subtitle="Validated sponsorship record synchronized in real time"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div
            ref={errorRef}
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Employee Code *</label>
            <input
              required
              value={employeeCode}
              onChange={(e) => setEmployeeCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Full Legal Name *</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Tariq Mahmood Afridi"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Work Email *</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="worker@example.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Phone / WhatsApp *</label>
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+44 7700 900123"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Nationality *</label>
            <input
              required
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Date of Birth *</label>
            <input
              type="date"
              required
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Passport Number *</label>
            <input
              required
              value={passportNumber}
              onChange={(e) => setPassportNumber(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Passport Expiry *</label>
            <input
              type="date"
              required
              value={passportExpiry}
              onChange={(e) => setPassportExpiry(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Visa Route *</label>
            <select
              value={visaType}
              onChange={(e) => setVisaType(e.target.value as VisaType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            >
              {VISA_TYPES.map((vt) => (
                <option key={vt} value={vt}>
                  {vt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Visa / BRP / eVisa Ref *</label>
            <input
              required
              value={visaNumber}
              onChange={(e) => setVisaNumber(e.target.value)}
              placeholder="UKVI-EVISA-..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Visa Issue Date *</label>
            <input
              type="date"
              required
              value={visaIssueDate}
              onChange={(e) => setVisaIssueDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Visa Expiry Date *</label>
            <input
              type="date"
              required
              value={visaExpiry}
              onChange={(e) => setVisaExpiry(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Visa Status Override</label>
            <select
              value={visaStatus}
              onChange={(e) => setVisaStatus(e.target.value as VisaStatus)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            >
              <option value="Active">Auto (Active / Expiring / Expired)</option>
              <option value="Pending Renewal">Pending Renewal</option>
              <option value="Suspended">Suspended</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Linked CoS Number</label>
            <input
              list="worker-cos-suggestions"
              value={cosNumber}
              onChange={(e) => setCosNumber(e.target.value)}
              placeholder="Select or enter CoS (e.g. C2G9Z48102A)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#1a365d] focus:outline-none"
            />
            <datalist id="worker-cos-suggestions">
              {cosAllocations
                .filter(
                  (c) =>
                    c.status === "Available" ||
                    c.status === "Draft" ||
                    (editingWorker && c.workerId === editingWorker.id)
                )
                .map((c) => (
                  <option key={c.id} value={c.cosNumber}>
                    {c.cosType} · {c.jobTitle} ({c.status})
                  </option>
                ))}
            </datalist>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Job Title *</label>
            <input
              required
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Cold-Chain Logistics Manager"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">UK SOC Code *</label>
            <select
              value={socCode}
              onChange={(e) => setSocCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            >
              {SOC_CODES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">CoS Fees (GBP £) *</label>
              {salaryGbp !== String(STANDARD_WORKER_SALARY_GBP) && (
                <button
                  type="button"
                  onClick={() => setSalaryGbp(String(STANDARD_WORKER_SALARY_GBP))}
                  className="text-[11px] font-semibold text-[#1a365d] hover:underline"
                >
                  Set £{STANDARD_WORKER_SALARY_GBP.toLocaleString("en-GB")}
                </button>
              )}
            </div>
            <input
              type="number"
              min={0}
              required
              value={salaryGbp}
              onChange={(e) => setSalaryGbp(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Branch / Worksite *</label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            >
              {BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Department *</label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end pb-2 sm:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={rightToWorkVerified}
                onChange={(e) => setRightToWorkVerified(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1a365d] focus:ring-[#1a365d]"
              />
              UKVI Right-to-Work (RTW) Share Code Verified
            </label>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Compliance Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Record biometric dates, dependants, or reporting notes..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1a365d] focus:outline-none"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#1a365d] px-5 py-2 text-sm font-semibold text-white hover:bg-[#13294b] disabled:opacity-60"
          >
            {saving ? "Saving..." : editingWorker ? "Save Changes" : "Create Worker"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
