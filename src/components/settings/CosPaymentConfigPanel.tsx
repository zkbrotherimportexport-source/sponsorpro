"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Edit3,
  Landmark,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import {
  calculateDynamicCosFees,
  DEFAULT_COS_PAYMENT_CONFIG,
  normalizeCosPaymentConfig,
} from "@/lib/cos-payment";
import {
  configurableFeeItemSchema,
  configurablePaymentMethodSchema,
} from "@/lib/schemas";
import { saveCosPaymentConfig } from "@/lib/firebase/firestore-service";
import { formatCurrencyGbp, getFriendlyErrorMessage } from "@/lib/utils";
import type {
  ConfigurableFeeItem,
  ConfigurablePaymentMethod,
  CosFeeCategory,
  CosPaymentConfigSettings,
  CosPaymentMethodType,
  CosType,
} from "@/types";

interface CosPaymentConfigPanelProps {
  onToast: (type: "success" | "error", text: string) => void;
}

export function CosPaymentConfigPanel({ onToast }: CosPaymentConfigPanelProps) {
  const { actor, permissions, permissionError } = useAuth();
  const { cosPaymentConfig, syncError } = useData();

  const [draft, setDraft] = useState<CosPaymentConfigSettings>(cosPaymentConfig);
  const [saving, setSaving] = useState(false);

  // Fee item modal state
  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [editingFee, setEditingFee] = useState<ConfigurableFeeItem | null>(null);
  const [feeCode, setFeeCode] = useState("");
  const [feeName, setFeeName] = useState("");
  const [feeDesc, setFeeDesc] = useState("");
  const [feeCategory, setFeeCategory] = useState<CosFeeCategory>("Base CoS Fee");
  const [feeAmount, setFeeAmount] = useState("0");
  const [feeAppliesTo, setFeeAppliesTo] = useState<"All" | "Defined" | "Undefined">("All");
  const [feePerYear, setFeePerYear] = useState(false);
  const [feeOptional, setFeeOptional] = useState(false);
  const [feeActive, setFeeActive] = useState(true);
  const [feeErr, setFeeErr] = useState<string | null>(null);

  // Payment method modal state
  const [methodModalOpen, setMethodModalOpen] = useState(false);
  const [editingMethod, setEditingMethod] = useState<ConfigurablePaymentMethod | null>(
    null
  );
  const [methodName, setMethodName] = useState("");
  const [methodType, setMethodType] = useState<CosPaymentMethodType>("Bank Transfer");
  const [methodInstructions, setMethodInstructions] = useState("");
  const [methodAccount, setMethodAccount] = useState("");
  const [methodPrefix, setMethodPrefix] = useState("PAY");
  const [methodRequiresProof, setMethodRequiresProof] = useState(false);
  const [methodActive, setMethodActive] = useState(true);
  const [methodErr, setMethodErr] = useState<string | null>(null);

  // Delete confirm state
  const [deleteFeeTarget, setDeleteFeeTarget] = useState<ConfigurableFeeItem | null>(null);
  const [deleteMethodTarget, setDeleteMethodTarget] =
    useState<ConfigurablePaymentMethod | null>(null);

  // Interactive calculator preview
  const [previewCosType, setPreviewCosType] = useState<CosType>("Defined");
  const [previewYears, setPreviewYears] = useState<number>(2);
  const [previewOptionalIds, setPreviewOptionalIds] = useState<string[]>([]);

  useEffect(() => {
    setDraft(cosPaymentConfig);
  }, [cosPaymentConfig]);

  const previewResult = useMemo(
    () =>
      calculateDynamicCosFees(draft, {
        cosType: previewCosType,
        durationYears: previewYears,
        selectedOptionalFeeIds: previewOptionalIds,
        paymentStatus: "Pending",
      }),
    [draft, previewCosType, previewYears, previewOptionalIds]
  );

  const persistConfig = async (nextConfig: CosPaymentConfigSettings, msg: string) => {
    if (!actor) {
      onToast(
        "error",
        permissionError || syncError || "Account sync is required before saving fee settings."
      );
      return;
    }
    if (!permissions.canManageSettings) {
      onToast("error", "Only Administrators can modify CoS fee and payment rules.");
      return;
    }
    setSaving(true);
    try {
      const normalized = normalizeCosPaymentConfig(nextConfig);
      await saveCosPaymentConfig(normalized, actor);
      setDraft(normalized);
      onToast("success", msg);
    } catch (err) {
      onToast("error", getFriendlyErrorMessage(err, "Failed to save fee configuration."));
    } finally {
      setSaving(false);
    }
  };

  const openAddFeeModal = () => {
    setEditingFee(null);
    setFeeErr(null);
    setFeeCode(`FEE-${draft.feeItems.length + 1}`);
    setFeeName("");
    setFeeDesc("");
    setFeeCategory("Base CoS Fee");
    setFeeAmount("150");
    setFeeAppliesTo("All");
    setFeePerYear(false);
    setFeeOptional(false);
    setFeeActive(true);
    setFeeModalOpen(true);
  };

  const openEditFeeModal = (item: ConfigurableFeeItem) => {
    setEditingFee(item);
    setFeeErr(null);
    setFeeCode(item.code);
    setFeeName(item.name);
    setFeeDesc(item.description);
    setFeeCategory(item.category);
    setFeeAmount(String(item.amountGbp));
    setFeeAppliesTo(item.appliesToCosType);
    setFeePerYear(item.perYear);
    setFeeOptional(item.optional);
    setFeeActive(item.active);
    setFeeModalOpen(true);
  };

  const handleSaveFeeItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeeErr(null);
    const candidate = {
      id: editingFee?.id || `fee-${Date.now()}`,
      code: feeCode.trim().toUpperCase(),
      name: feeName.trim(),
      description: feeDesc.trim(),
      category: feeCategory,
      amountGbp: Number(feeAmount),
      appliesToCosType: feeAppliesTo,
      perYear: feePerYear,
      optional: feeOptional,
      active: feeActive,
      sortOrder: editingFee?.sortOrder ?? draft.feeItems.length + 1,
    };

    const parsed = configurableFeeItemSchema.safeParse(candidate);
    if (!parsed.success) {
      setFeeErr(parsed.error.issues[0]?.message || "Invalid fee rule.");
      return;
    }

    const nextItems = editingFee
      ? draft.feeItems.map((f) => (f.id === editingFee.id ? parsed.data : f))
      : [...draft.feeItems, parsed.data];

    await persistConfig(
      { ...draft, feeItems: nextItems },
      editingFee
        ? `Updated fee item "${parsed.data.name}".`
        : `Added fee item "${parsed.data.name}".`
    );
    setFeeModalOpen(false);
  };

  const openAddMethodModal = () => {
    setEditingMethod(null);
    setMethodErr(null);
    setMethodName("");
    setMethodType("Bank Transfer");
    setMethodInstructions("");
    setMethodAccount("");
    setMethodPrefix("PAY");
    setMethodRequiresProof(false);
    setMethodActive(true);
    setMethodModalOpen(true);
  };

  const openEditMethodModal = (m: ConfigurablePaymentMethod) => {
    setEditingMethod(m);
    setMethodErr(null);
    setMethodName(m.name);
    setMethodType(m.methodType);
    setMethodInstructions(m.instructions);
    setMethodAccount(m.accountDetails);
    setMethodPrefix(m.referencePrefix);
    setMethodRequiresProof(m.requiresProof);
    setMethodActive(m.active);
    setMethodModalOpen(true);
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    setMethodErr(null);
    const candidate = {
      id: editingMethod?.id || `pm-${Date.now()}`,
      name: methodName.trim(),
      methodType,
      instructions: methodInstructions.trim(),
      accountDetails: methodAccount.trim(),
      referencePrefix: methodPrefix.trim().toUpperCase(),
      requiresProof: methodRequiresProof,
      active: methodActive,
    };

    const parsed = configurablePaymentMethodSchema.safeParse(candidate);
    if (!parsed.success) {
      setMethodErr(parsed.error.issues[0]?.message || "Invalid payment method.");
      return;
    }

    const nextMethods = editingMethod
      ? draft.paymentMethods.map((m) => (m.id === editingMethod.id ? parsed.data : m))
      : [...draft.paymentMethods, parsed.data];

    await persistConfig(
      { ...draft, paymentMethods: nextMethods },
      editingMethod
        ? `Updated payment method "${parsed.data.name}".`
        : `Added payment method "${parsed.data.name}".`
    );
    setMethodModalOpen(false);
  };

  const handleToggleFeeActive = async (fee: ConfigurableFeeItem) => {
    const nextItems = draft.feeItems.map((f) =>
      f.id === fee.id ? { ...f, active: !f.active } : f
    );
    await persistConfig(
      { ...draft, feeItems: nextItems },
      `${fee.name} ${!fee.active ? "enabled" : "disabled"}.`
    );
  };

  const handleToggleMethodActive = async (method: ConfigurablePaymentMethod) => {
    const nextMethods = draft.paymentMethods.map((m) =>
      m.id === method.id ? { ...m, active: !m.active } : m
    );
    await persistConfig(
      { ...draft, paymentMethods: nextMethods },
      `${method.name} ${!method.active ? "enabled" : "disabled"}.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Verification Policy & Overview Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1a365d]/10 text-[#1a365d]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1a365d]">
                CoS Fee Schedule &amp; Manual Payment Rules
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                All CoS application fees and manual payment options are admin-configured.
                Payment statuses can be switched manually between{" "}
                <strong>Unpaid (Pending)</strong> and <strong>Paid</strong> via the status
                dropdown without uploading receipts.
              </p>
            </div>
          </div>

          {permissions.canManageSettings && (
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void persistConfig(
                  DEFAULT_COS_PAYMENT_CONFIG,
                  "Restored default editable CoS fee schedule and payment methods."
                )
              }
              className="inline-flex h-9 items-center gap-1.5 self-start rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Defaults
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700">
            <input
              type="checkbox"
              disabled={!permissions.canManageSettings || saving}
              checked={draft.requireAdminVerificationForPaid}
              onChange={(e) =>
                void persistConfig(
                  {
                    ...draft,
                    requireAdminVerificationForPaid: e.target.checked,
                  },
                  "Updated payment verification requirement."
                )
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1a365d]"
            />
            <span>
              <strong className="block text-slate-900">
                Confirm Before Finalising Paid Status
              </strong>
              <span className="text-[11px] text-slate-500">
                Tracks officer verification metadata whenever a payment status is set to Paid.
              </span>
            </span>
          </label>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <label className="mb-1 block font-semibold text-slate-800">
              Receipt Issuer Policy Note
            </label>
            <div className="flex gap-2">
              <input
                disabled={!permissions.canManageSettings}
                value={draft.receiptIssuerNote}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, receiptIssuerNote: e.target.value }))
                }
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
              />
              {permissions.canManageSettings && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void persistConfig(draft, "Saved receipt footer policy note.")
                  }
                  className="rounded-lg bg-[#1a365d] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#13294b]"
                >
                  Save
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Configurable Fee Items Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#1a365d]">
              <Receipt className="h-4 w-4 text-[#d4af37]" />
              Configurable CoS Fee Items ({draft.feeItems.length})
            </h3>
            <p className="text-xs text-slate-500">
              Create flat fees, per-year surcharges, or optional add-ons applied automatically
              when users allocate or apply for a CoS.
            </p>
          </div>
          {permissions.canManageSettings && (
            <button
              type="button"
              onClick={openAddFeeModal}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#1a365d] px-3.5 text-xs font-semibold text-white hover:bg-[#13294b] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 text-[#d4af37]" />
              Add Fee Item
            </button>
          )}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Fee Code &amp; Name</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Applies To</th>
                <th className="px-4 py-3">Rate / Amount</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Status</th>
                {permissions.canManageSettings && (
                  <th className="px-4 py-3 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {draft.feeItems.map((fee) => (
                <tr key={fee.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1a365d]">
                        {fee.code}
                      </span>
                      <span className="font-semibold text-slate-900">{fee.name}</span>
                    </div>
                    {fee.description && (
                      <p className="mt-0.5 text-[11px] text-slate-500">{fee.description}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{fee.category}</td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      label={fee.appliesToCosType}
                      tone={fee.appliesToCosType === "Defined" ? "navy" : "slate"}
                      dot={false}
                    />
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-900 tabular-nums">
                    {formatCurrencyGbp(fee.amountGbp)}
                    {fee.perYear && (
                      <span className="ml-1 font-normal text-slate-500">/ year</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {fee.optional ? "Optional Add-on" : "Mandatory"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      label={fee.active ? "Active" : "Disabled"}
                      tone={fee.active ? "emerald" : "slate"}
                    />
                  </td>
                  {permissions.canManageSettings && (
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditFeeModal(fee)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                          aria-label={`Edit fee ${fee.name}`}
                          title={`Edit ${fee.name}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleFeeActive(fee)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {fee.active ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteFeeTarget(fee)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Delete fee ${fee.name}`}
                          title={`Delete ${fee.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-200 md:hidden">
          {draft.feeItems.map((fee) => (
            <div key={fee.id} className="p-4 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold text-[#1a365d]">
                    {fee.code}
                  </span>
                  <div className="font-semibold text-slate-900">{fee.name}</div>
                </div>
                <span className="text-sm font-bold text-[#1a365d] tabular-nums">
                  {formatCurrencyGbp(fee.amountGbp)}
                  {fee.perYear ? "/yr" : ""}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge label={fee.appliesToCosType} dot={false} />
                <StatusBadge label={fee.optional ? "Optional" : "Mandatory"} dot={false} tone="slate" />
                <StatusBadge
                  label={fee.active ? "Active" : "Disabled"}
                  tone={fee.active ? "emerald" : "slate"}
                />
              </div>
              {permissions.canManageSettings && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditFeeModal(fee)}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 font-semibold text-[#1a365d]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFeeActive(fee)}
                    className="inline-flex h-8 items-center rounded-lg border border-slate-300 px-3 font-semibold text-slate-700"
                  >
                    {fee.active ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteFeeTarget(fee)}
                    className="inline-flex h-8 items-center rounded-lg border border-rose-200 px-2.5 text-rose-600"
                    aria-label={`Delete fee ${fee.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Configurable Payment Methods */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#1a365d]">
              <Landmark className="h-4 w-4 text-[#d4af37]" />
              Configured Manual Payment Methods ({draft.paymentMethods.length})
            </h3>
            <p className="text-xs text-slate-500">
              Manage Bank Transfer, Card Payment, and custom settlement methods shown during CoS
              fee selection and manual Paid / Unpaid status updates.
            </p>
          </div>
          {permissions.canManageSettings && (
            <button
              type="button"
              onClick={openAddMethodModal}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#1a365d] px-3.5 text-xs font-semibold text-white hover:bg-[#13294b] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 text-[#d4af37]" />
              Add Payment Method
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-3">
          {draft.paymentMethods.map((method) => (
            <div
              key={method.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <CreditCard className="h-4 w-4 text-[#1a365d]" />
                      <h4 className="text-xs font-bold text-slate-900">{method.name}</h4>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {method.methodType} · Prefix{" "}
                      <span className="font-mono font-semibold text-[#1a365d]">
                        {method.referencePrefix}
                      </span>
                    </span>
                  </div>
                  <StatusBadge
                    label={method.active ? "Active" : "Disabled"}
                    tone={method.active ? "emerald" : "slate"}
                    dot={false}
                  />
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {method.instructions}
                </p>

                {method.accountDetails && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-[10px] text-slate-700">
                    {method.accountDetails}
                  </div>
                )}

                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 ${
                      method.requiresProof ? "text-amber-600" : "text-emerald-600"
                    }`}
                  />
                  {method.requiresProof
                    ? "Receipt / Proof of payment noted"
                    : "Manual Paid / Unpaid dropdown (no upload needed)"}
                </div>
              </div>

              {permissions.canManageSettings && (
                <div className="flex items-center gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => openEditMethodModal(method)}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#1a365d] hover:bg-slate-100"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleMethodActive(method)}
                    className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {method.active ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteMethodTarget(method)}
                    className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-white px-2 text-rose-600 hover:bg-rose-50"
                    aria-label={`Delete payment method ${method.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Live Fee Schedule Simulator */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#1a365d]">
              Live CoS Fee Calculation Preview
            </h3>
            <p className="text-xs text-slate-500">
              Test how users see applicable fees and total payable when allocating or applying for
              a CoS.
            </p>
          </div>
          <div className="rounded-xl bg-[#1a365d] px-4 py-2 text-right text-white">
            <div className="text-[10px] uppercase tracking-wider text-slate-200">
              Estimated Payable
            </div>
            <div className="text-lg font-bold tabular-nums">
              {formatCurrencyGbp(previewResult.totalPayableGbp)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              CoS Type
            </label>
            <select
              value={previewCosType}
              onChange={(e) => setPreviewCosType(e.target.value as CosType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="Defined">Defined CoS</option>
              <option value="Undefined">Undefined CoS</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Duration (Years)
            </label>
            <select
              value={previewYears}
              onChange={(e) => setPreviewYears(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {[1, 2, 3, 4, 5].map((y) => (
                <option key={y} value={y}>
                  {y} {y === 1 ? "Year" : "Years"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Optional Services
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              {draft.feeItems
                .filter(
                  (f) =>
                    f.active &&
                    f.optional &&
                    (f.appliesToCosType === "All" ||
                      f.appliesToCosType === previewCosType)
                )
                .map((opt) => (
                  <label
                    key={opt.id}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={previewOptionalIds.includes(opt.id)}
                      onChange={(e) =>
                        setPreviewOptionalIds((prev) =>
                          e.target.checked
                            ? [...prev, opt.id]
                            : prev.filter((id) => id !== opt.id)
                        )
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#1a365d]"
                    />
                    {opt.name} ({formatCurrencyGbp(opt.amountGbp)})
                  </label>
                ))}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 divide-y divide-slate-200 text-xs">
          {previewResult.lineItems.length === 0 ? (
            <div className="p-4 text-center text-slate-500">
              No active fees match the selected criteria.
            </div>
          ) : (
            previewResult.lineItems.map((line) => (
              <div
                key={line.feeId}
                className="flex items-center justify-between px-4 py-2.5"
              >
                <div>
                  <span className="font-semibold text-slate-900">{line.name}</span>
                  <span className="ml-2 text-[11px] text-slate-500">
                    {line.perYear
                      ? `${formatCurrencyGbp(line.unitAmountGbp)} × ${line.quantity} yr(s)`
                      : "Flat fee"}
                  </span>
                </div>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatCurrencyGbp(line.totalGbp)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Add / Edit Fee Item Modal */}
      <Modal
        open={feeModalOpen}
        onClose={() => !saving && setFeeModalOpen(false)}
        size="md"
        title={editingFee ? `Edit Fee Rule · ${editingFee.name}` : "Add CoS Fee Item"}
        subtitle="Configure custom application fees, per-year levies, or optional services"
      >
        <form onSubmit={handleSaveFeeItem} className="space-y-4 text-xs">
          {feeErr && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
              {feeErr}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">Fee Code *</label>
              <input
                required
                value={feeCode}
                onChange={(e) => setFeeCode(e.target.value)}
                placeholder="e.g. COS-BASE"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Amount (GBP £) *</label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={feeAmount}
                onChange={(e) => setFeeAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">Fee Name *</label>
              <input
                required
                value={feeName}
                onChange={(e) => setFeeName(e.target.value)}
                placeholder="e.g. CoS Processing Fee"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Category</label>
              <select
                value={feeCategory}
                onChange={(e) => setFeeCategory(e.target.value as CosFeeCategory)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Base CoS Fee">Base CoS Fee</option>
                <option value="Per-Year Surcharge">Per-Year Surcharge</option>
                <option value="Optional Service">Optional Service</option>
                <option value="Admin / Processing">Admin / Processing</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Applies To CoS Type</label>
              <select
                value={feeAppliesTo}
                onChange={(e) =>
                  setFeeAppliesTo(e.target.value as "All" | "Defined" | "Undefined")
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="All">All CoS Types</option>
                <option value="Defined">Defined Only</option>
                <option value="Undefined">Undefined Only</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">Description</label>
              <input
                value={feeDesc}
                onChange={(e) => setFeeDesc(e.target.value)}
                placeholder="Brief breakdown note shown to applicants"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={feePerYear}
                onChange={(e) => setFeePerYear(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
              />
              Multiply by Sponsorship Years
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={feeOptional}
                onChange={(e) => setFeeOptional(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
              />
              Optional Add-On
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={feeActive}
                onChange={(e) => setFeeActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
              />
              Active
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setFeeModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#1a365d] px-4 py-2 font-semibold text-white hover:bg-[#13294b]"
            >
              {saving ? "Saving..." : editingFee ? "Update Fee" : "Add Fee"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Payment Method Modal */}
      <Modal
        open={methodModalOpen}
        onClose={() => !saving && setMethodModalOpen(false)}
        size="md"
        title={
          editingMethod
            ? `Edit Payment Method · ${editingMethod.name}`
            : "Add Payment Method"
        }
        subtitle="Define manual settlement instructions and reference prefix for CoS fee tracking"
      >
        <form onSubmit={handleSaveMethod} className="space-y-4 text-xs">
          {methodErr && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
              {methodErr}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">Method Name *</label>
              <input
                required
                value={methodName}
                onChange={(e) => setMethodName(e.target.value)}
                placeholder="e.g. Bank Transfer (BACS)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Method Type *</label>
              <select
                value={methodType}
                onChange={(e) =>
                  setMethodType(e.target.value as CosPaymentMethodType)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Card Payment">Card Payment</option>
                <option value="Portal / Account">Portal / Account</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Reference Prefix *</label>
              <input
                required
                maxLength={8}
                value={methodPrefix}
                onChange={(e) => setMethodPrefix(e.target.value)}
                placeholder="e.g. BACS"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Account / Desk Details
              </label>
              <input
                value={methodAccount}
                onChange={(e) => setMethodAccount(e.target.value)}
                placeholder="Sort code, account no, or finance desk note"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">
                Payment Instructions Shown to Applicants *
              </label>
              <textarea
                required
                rows={3}
                value={methodInstructions}
                onChange={(e) => setMethodInstructions(e.target.value)}
                placeholder="Explain how to complete payment and what reference or proof to submit..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={methodRequiresProof}
                onChange={(e) => setMethodRequiresProof(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
              />
              Mark Proof Reference Advisable (Optional)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={methodActive}
                onChange={(e) => setMethodActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
              />
              Active
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setMethodModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#1a365d] px-4 py-2 font-semibold text-white hover:bg-[#13294b]"
            >
              {saving ? "Saving..." : editingMethod ? "Update Method" : "Add Method"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteFeeTarget)}
        onClose={() => setDeleteFeeTarget(null)}
        busy={saving}
        title={`Remove Fee Rule · ${deleteFeeTarget?.name || ""}`}
        description={`Remove "${deleteFeeTarget?.name || ""}" from the active CoS fee schedule? Existing transaction snapshots remain preserved.`}
        confirmLabel="Remove Fee"
        onConfirm={async () => {
          if (!deleteFeeTarget) return;
          const next = draft.feeItems.filter((f) => f.id !== deleteFeeTarget.id);
          await persistConfig(
            { ...draft, feeItems: next },
            `Removed fee item "${deleteFeeTarget.name}".`
          );
          setDeleteFeeTarget(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteMethodTarget)}
        onClose={() => setDeleteMethodTarget(null)}
        busy={saving}
        title={`Remove Payment Method · ${deleteMethodTarget?.name || ""}`}
        description={`Remove "${deleteMethodTarget?.name || ""}" from configured payment options? Historical receipts remain intact.`}
        confirmLabel="Remove Method"
        onConfirm={async () => {
          if (!deleteMethodTarget) return;
          const next = draft.paymentMethods.filter(
            (m) => m.id !== deleteMethodTarget.id
          );
          await persistConfig(
            { ...draft, paymentMethods: next },
            `Removed payment method "${deleteMethodTarget.name}".`
          );
          setDeleteMethodTarget(null);
        }}
      />
    </div>
  );
}
