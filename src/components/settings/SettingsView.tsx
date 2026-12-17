"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  Building2,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  Edit3,
  Eye,
  KeyRound,
  Mail,
  Receipt,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { CosPaymentConfigPanel } from "@/components/settings/CosPaymentConfigPanel";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import { ToastStack, type ToastMessage } from "@/components/ui/Toast";
import {
  computeNextAuditClearCutoff,
  partitionAuditLogsByCutoff,
} from "@/lib/log-utils";
import { orgSettingsSchema } from "@/lib/schemas";
import {
  deleteTeamUser,
  saveSettingsDoc,
  setAuditLogsClearedBefore,
  updateTeamUserRole,
} from "@/lib/firebase/firestore-service";
import { seedComplianceData } from "@/lib/firebase/seed";
import { formatDateTime, getFriendlyErrorMessage } from "@/lib/utils";
import type {
  AuditLog,
  IntegrationSettings,
  OrgSettings,
  TeamUser,
  UserRole,
} from "@/types";

type SettingsTab = "organization" | "fees" | "team" | "integrations" | "audit";

export function SettingsView() {
  const { actor, profile, permissions, permissionError, getIdToken, sendResetEmail, updateOwnAccount } = useAuth();
  const {
    orgSettings,
    integrationSettings,
    teamUsers,
    auditLogs,
    workers,
    syncError,
    globalSearch,
  } = useData();

  const [tab, setTab] = useState<SettingsTab>("organization");
  const [orgForm, setOrgForm] = useState<OrgSettings>(orgSettings);
  const [intForm, setIntForm] = useState<IntegrationSettings>(integrationSettings);
  const [myName, setMyName] = useState(profile?.fullName || "");
  const [myDept, setMyDept] = useState(profile?.department || "");
  const [myPhone, setMyPhone] = useState(profile?.phone || "");
  const [savingMyProfile, setSavingMyProfile] = useState(false);
  const [savingOrg, setSavingOrg] = useState(false);
  const [savingInt, setSavingInt] = useState(false);
  const [testEmailAddr, setTestEmailAddr] = useState("");
  const [testingEmail, setTestingEmail] = useState(false);
  const [emailHealth, setEmailHealth] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Team edit / delete state
  const [editingMember, setEditingMember] = useState<TeamUser | null>(null);
  const [memberName, setMemberName] = useState("");
  const [memberDept, setMemberDept] = useState("");
  const [memberPhone, setMemberPhone] = useState("");
  const [memberRole, setMemberRole] = useState<UserRole>("Staff");
  const [memberActive, setMemberActive] = useState(true);
  const [savingMember, setSavingMember] = useState(false);
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<TeamUser | null>(null);
  const [deletingMember, setDeletingMember] = useState(false);

  // Audit table state
  const [auditSearch, setAuditSearch] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("All");
  const [auditSortField, setAuditSortField] = useState("createdAt");
  const [auditSortDir, setAuditSortDir] = useState<"asc" | "desc">("desc");
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(10);
  const [showArchivedAudit, setShowArchivedAudit] = useState(false);
  const [clearAuditConfirmOpen, setClearAuditConfirmOpen] = useState(false);
  const [clearingAudit, setClearingAudit] = useState(false);
  const [viewAuditLog, setViewAuditLog] = useState<AuditLog | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = (type: "success" | "error", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, type, text }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 4500);
  };

  useEffect(() => {
    setOrgForm(orgSettings);
  }, [orgSettings]);

  useEffect(() => {
    setIntForm(integrationSettings);
  }, [integrationSettings]);

  useEffect(() => {
    if (profile) {
      setMyName(profile.fullName || "");
      setMyDept(profile.department || "");
      setMyPhone(profile.phone || "");
    }
  }, [profile]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab") as SettingsTab | null;
    if (t && ["organization", "fees", "team", "integrations", "audit"].includes(t)) {
      setTab(t);
    }
  }, []);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageSettings) return;
    const parsed = orgSettingsSchema.safeParse(orgForm);
    if (!parsed.success) {
      pushToast("error", parsed.error.issues[0]?.message || "Invalid organization data.");
      return;
    }
    setSavingOrg(true);
    try {
      await saveSettingsDoc("organization", parsed.data, actor);
      pushToast("success", "Organization profile saved.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Save failed."));
    } finally {
      setSavingOrg(false);
    }
  };

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageSettings) return;
    setSavingInt(true);
    try {
      await saveSettingsDoc("integrations", intForm, actor);
      pushToast("success", "Storage and email alert settings saved.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Save failed."));
    } finally {
      setSavingInt(false);
    }
  };

  const handleTestEmailService = async () => {
    setTestingEmail(true);
    setEmailHealth(null);
    try {
      const token = await getIdToken();
      const res = await fetch("/api/brevo/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          testEmail: testEmailAddr.trim(),
          senderName: intForm.brevoSenderName,
          senderEmail: intForm.brevoSenderEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Email service connection check failed.");
      }
      if (testEmailAddr.trim() && !json.testEmailSent) {
        throw new Error(
          json.testError || "Connection succeeded, but sending the test email failed."
        );
      }
      const msg = json.testEmailSent
        ? `Connected (${json.email || "Verified Sender"}) & test email sent!`
        : json.senderConfigured === false
          ? `Connected, but verified sender email is not set yet (${json.plan || "Active"}).`
          : `Email Service Connected (${json.email || json.plan || "Active"})`;
      setEmailHealth(msg);
      pushToast("success", msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Email verification failed.";
      setEmailHealth(`Error: ${msg}`);
      pushToast("error", msg);
    } finally {
      setTestingEmail(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canSeedDemo) return;
    setSeeding(true);
    try {
      await seedComplianceData(actor);
      pushToast("success", "Sponsored CoS and worker records populated.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Seed failed."));
    } finally {
      setSeeding(false);
    }
  };

  const handleRoleChange = async (uid: string, fullName: string, role: UserRole) => {
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageUsers) return;
    try {
      await updateTeamUserRole(uid, fullName, { role }, actor);
      pushToast("success", `Updated ${fullName}'s role to ${role}.`);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Role update failed."));
    }
  };

  const handleToggleUserActive = async (
    uid: string,
    fullName: string,
    active: boolean
  ) => {
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageUsers) return;
    try {
      await updateTeamUserRole(uid, fullName, { active: !active }, actor);
      pushToast("success", `${fullName} ${!active ? "activated" : "deactivated"}.`);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Status update failed."));
    }
  };

  const openEditMemberModal = (member: TeamUser) => {
    setEditingMember(member);
    setMemberName(member.fullName || "");
    setMemberDept(member.department || "");
    setMemberPhone(member.phone || "");
    setMemberRole(member.role);
    setMemberActive(Boolean(member.active));
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageUsers || !editingMember) return;
    if (memberName.trim().length < 2) {
      pushToast("error", "Full name must be at least 2 characters.");
      return;
    }
    setSavingMember(true);
    try {
      await updateTeamUserRole(
        editingMember.uid,
        editingMember.fullName,
        {
          fullName: memberName.trim(),
          department: memberDept.trim(),
          phone: memberPhone.trim(),
          role: memberRole,
          active: memberActive,
        },
        actor
      );
      pushToast("success", `Updated team profile for ${memberName.trim()}.`);
      setEditingMember(null);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to update team member."));
    } finally {
      setSavingMember(false);
    }
  };

  const handleConfirmDeleteMember = async () => {
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageUsers || !deleteMemberTarget) return;
    setDeletingMember(true);
    try {
      await deleteTeamUser(deleteMemberTarget.uid, deleteMemberTarget.fullName, actor);
      pushToast("success", `Removed ${deleteMemberTarget.fullName} from team list.`);
      setDeleteMemberTarget(null);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to remove team account."));
    } finally {
      setDeletingMember(false);
    }
  };

  const { visible: auditBaseLogs, archivedCount } = useMemo(
    () =>
      partitionAuditLogsByCutoff(
        auditLogs,
        orgSettings.auditClearedBefore,
        showArchivedAudit
      ),
    [auditLogs, orgSettings.auditClearedBefore, showArchivedAudit]
  );

  const handleClearAuditView = async () => {
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageUsers) return;
    setClearingAudit(true);
    try {
      const cutoff = computeNextAuditClearCutoff(auditLogs);
      await setAuditLogsClearedBefore(cutoff, actor);
      setShowArchivedAudit(false);
      setAuditPage(1);
      setClearAuditConfirmOpen(false);
      pushToast("success", "Audit log view cleared. Earlier records remain archived.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to clear audit logs view."));
    } finally {
      setClearingAudit(false);
    }
  };

  const handleRestoreAuditView = async () => {
    if (!actor) {
      pushToast("error", permissionError || syncError || "Account sync is required.");
      return;
    }
    if (!permissions.canManageUsers) return;
    try {
      await setAuditLogsClearedBefore("", actor);
      setShowArchivedAudit(false);
      setAuditPage(1);
      pushToast("success", "All archived audit logs restored to active view.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to restore audit logs."));
    }
  };

  const filteredAudit = useMemo(() => {
    const q = (auditSearch || globalSearch).trim().toLowerCase();
    return auditBaseLogs
      .filter((l) => {
        if (q) {
          const hay = `${l.actorName} ${l.action} ${l.entityName} ${l.details}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (auditActionFilter !== "All" && l.action !== auditActionFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const dir = auditSortDir === "asc" ? 1 : -1;
        switch (auditSortField) {
          case "actorName":
            return a.actorName.localeCompare(b.actorName) * dir;
          case "action":
            return a.action.localeCompare(b.action) * dir;
          case "createdAt":
          default:
            return (a.createdAt || "").localeCompare(b.createdAt || "") * dir;
        }
      });
  }, [auditBaseLogs, auditSearch, globalSearch, auditActionFilter, auditSortField, auditSortDir]);

  const paginatedAudit = useMemo(() => {
    const start = (auditPage - 1) * auditPageSize;
    return filteredAudit.slice(start, start + auditPageSize);
  }, [filteredAudit, auditPage, auditPageSize]);

  const handleExportAuditCsv = () => {
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const headers = ["Timestamp", "Actor", "Role", "Action", "Entity Type", "Entity", "Details"];
    const csv = [
      headers.map(escape).join(","),
      ...filteredAudit.map((l) =>
        [
          formatDateTime(l.createdAt),
          l.actorName,
          l.actorRole,
          l.action,
          l.entityType,
          l.entityName,
          l.details,
        ]
          .map(escape)
          .join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sponsorpro-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast("success", `Exported ${filteredAudit.length} audit entries to CSV.`);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <h1 className="text-xl font-bold tracking-tight text-[#1a365d] sm:text-2xl">
          System Settings, RBAC &amp; Audit Logs
        </h1>
        <p className="mt-1 text-xs text-slate-500 sm:text-sm">
          Configure sponsor licence profile, role-based permissions, document
          storage, automated alerts, and review immutable audit logs.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1.5 sm:inline-flex sm:flex-wrap sm:items-center">
          {(
            [
              { id: "organization", label: "Organization", icon: Building2 },
              { id: "fees", label: "CoS Fees & Methods", icon: Receipt },
              { id: "team", label: "Users & RBAC", icon: Users },
              { id: "integrations", label: "System Config", icon: Cloud },
              {
                id: "audit",
                label: `Audit Logs (${partitionAuditLogsByCutoff(auditLogs, orgSettings.auditClearedBefore, false).visible.length})`,
                icon: Shield,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap tabular-nums ${
                  tab === t.id
                    ? "bg-[#1a365d] text-white shadow-xs"
                    : "text-slate-600 hover:bg-white hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* CoS Fees & Payment Methods Tab */}
      {tab === "fees" && <CosPaymentConfigPanel onToast={pushToast} />}

      {/* Organization Tab */}
      {tab === "organization" && (
        <form
          onSubmit={handleSaveOrg}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Brand Name</label>
              <input
                disabled={!permissions.canManageSettings}
                value={orgForm.companyName}
                onChange={(e) => setOrgForm({ ...orgForm, companyName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Legal Entity Name</label>
              <input
                disabled={!permissions.canManageSettings}
                value={orgForm.legalEntity}
                onChange={(e) => setOrgForm({ ...orgForm, legalEntity: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">UKVI Sponsor Licence #</label>
              <input
                disabled={!permissions.canManageSettings}
                value={orgForm.sponsorLicenceNumber}
                onChange={(e) =>
                  setOrgForm({ ...orgForm, sponsorLicenceNumber: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Authorising Officer</label>
              <input
                disabled={!permissions.canManageSettings}
                value={orgForm.authorisingOfficer}
                onChange={(e) =>
                  setOrgForm({ ...orgForm, authorisingOfficer: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          {permissions.canManageSettings && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingOrg}
                className="rounded-xl bg-[#1a365d] px-5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
              >
                {savingOrg ? "Saving..." : "Save Organization Profile"}
              </button>
            </div>
          )}
        </form>
      )}

      {/* Team & RBAC Tab */}
      {tab === "team" && (
        <div className="space-y-5">
          {/* Current User Profile & Password Reset */}
          {profile && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    My Account &amp; Security
                  </h2>
                  <p className="text-xs text-slate-500">
                    Signed in as <strong>{profile.email}</strong> ({profile.role})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await sendResetEmail(profile.email);
                      pushToast("success", `Password reset email sent to ${profile.email}.`);
                    } catch (err) {
                      pushToast("error", err instanceof Error ? err.message : "Could not send reset email.");
                    }
                  }}
                  className="self-start rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1a365d] hover:bg-slate-50"
                >
                  Send Password Reset Email
                </button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingMyProfile(true);
                  try {
                    await updateOwnAccount({
                      fullName: myName,
                      department: myDept,
                      phone: myPhone,
                    });
                    pushToast("success", "Your profile details have been updated.");
                  } catch (err) {
                    pushToast("error", err instanceof Error ? err.message : "Update failed.");
                  } finally {
                    setSavingMyProfile(false);
                  }
                }}
                className="grid grid-cols-1 gap-3 sm:grid-cols-4"
              >
                <input
                  required
                  value={myName}
                  onChange={(e) => setMyName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  value={myDept}
                  onChange={(e) => setMyDept(e.target.value)}
                  placeholder="Department"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  value={myPhone}
                  onChange={(e) => setMyPhone(e.target.value)}
                  placeholder="Phone"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={savingMyProfile}
                  className="rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
                >
                  {savingMyProfile ? "Saving..." : "Update My Profile"}
                </button>
              </form>
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Registered Team Accounts ({teamUsers.length})
              </h2>
              <p className="text-xs text-slate-500">
                Users provisioned by an Administrator initialize as Staff on first
                sign-in (or Admin for the initial workspace user). Admins can promote
                roles to Manager or Admin.
              </p>
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 font-semibold text-slate-600">User</th>
                    <th className="px-4 py-3 font-semibold text-slate-600">Department</th>
                    <th className="px-4 py-3 font-semibold text-slate-600">Role</th>
                    <th className="px-4 py-3 font-semibold text-slate-600">Status</th>
                    <th className="px-4 py-3 text-right font-semibold text-slate-600">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teamUsers.map((u) => (
                    <tr key={u.uid}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{u.fullName}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{u.department}</td>
                      <td className="px-4 py-3">
                        {permissions.canManageUsers && u.uid !== actor?.uid ? (
                          <select
                            value={u.role}
                            onChange={(e) =>
                              void handleRoleChange(u.uid, u.fullName, e.target.value as UserRole)
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium"
                          >
                            <option value="Admin">Admin</option>
                            <option value="Manager">Manager</option>
                            <option value="Staff">Staff</option>
                          </select>
                        ) : (
                          <StatusBadge label={u.role} dot={false} />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          label={u.active ? "Active" : "Disabled"}
                          tone={u.active ? "emerald" : "rose"}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        {permissions.canManageUsers && u.uid !== actor?.uid && (
                          <div className="flex justify-end items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditMemberModal(u)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                              title={`Edit ${u.fullName}`}
                              aria-label={`Edit ${u.fullName}`}
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await sendResetEmail(u.email);
                                  pushToast("success", `Password reset email sent to ${u.email}.`);
                                } catch (err) {
                                  pushToast("error", err instanceof Error ? err.message : "Reset failed.");
                                }
                              }}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-[#1a365d] hover:bg-slate-50 whitespace-nowrap"
                            >
                              Reset Password
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleUserActive(u.uid, u.fullName, u.active)
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              {u.active ? "Deactivate" : "Activate"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteMemberTarget(u)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title={`Delete ${u.fullName}`}
                              aria-label={`Delete ${u.fullName}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-slate-200 md:hidden">
              {teamUsers.map((u) => (
                <div key={u.uid} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900">{u.fullName}</div>
                      <div className="text-[11px] text-slate-500">
                        {u.email} · {u.department || "Compliance"}
                      </div>
                    </div>
                    <StatusBadge
                      label={u.active ? "Active" : "Disabled"}
                      tone={u.active ? "emerald" : "rose"}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    {permissions.canManageUsers && u.uid !== actor?.uid ? (
                      <select
                        value={u.role}
                        onChange={(e) =>
                          void handleRoleChange(u.uid, u.fullName, e.target.value as UserRole)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                      >
                        <option value="Admin">Admin</option>
                        <option value="Manager">Manager</option>
                        <option value="Staff">Staff</option>
                      </select>
                    ) : (
                      <StatusBadge label={u.role} dot={false} />
                    )}
                    {permissions.canManageUsers && u.uid !== actor?.uid && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditMemberModal(u)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-[#1a365d]"
                          aria-label={`Edit ${u.fullName}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await sendResetEmail(u.email);
                              pushToast("success", `Password reset email sent to ${u.email}.`);
                            } catch (err) {
                              pushToast("error", err instanceof Error ? err.message : "Reset failed.");
                            }
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-[#1a365d]"
                          title={`Reset password for ${u.fullName}`}
                          aria-label={`Reset password for ${u.fullName}`}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleUserActive(u.uid, u.fullName, u.active)
                          }
                          className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700"
                        >
                          {u.active ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteMemberTarget(u)}
                          className="inline-flex h-8 items-center justify-center rounded-lg border border-rose-200 px-2 text-rose-600 hover:bg-rose-50"
                          aria-label={`Delete ${u.fullName}`}
                          title={`Delete ${u.fullName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* RBAC Matrix */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="text-sm font-semibold text-slate-900">
              Role-Based Access Control (RBAC) Matrix
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Capability</th>
                    <th className="py-2 px-4">Admin</th>
                    <th className="py-2 px-4">Manager</th>
                    <th className="py-2 px-4">Staff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {[
                    ["View Dashboard, Workers, CoS, Reports", "Yes", "Yes", "Yes"],
                    ["Add/Edit Workers & Upload Vault Docs", "Yes", "Yes", "Yes"],
                    ["Create & Submit Visa Application Drafts", "Yes", "Yes", "Yes"],
                    ["Approve / Reject Visa Applications", "Yes", "Yes", "No"],
                    ["Allocate CoS & Adjust Annual CoS Quotas", "Yes", "Yes", "No"],
                    ["Configure CoS Fees & Payment Methods", "Yes", "No", "No"],
                    ["Verify Payment Proofs & Approve Paid CoS", "Yes", "No", "No"],
                    ["Dispatch Automated Expiry Alerts", "Yes", "Yes", "No"],
                    ["Manage Team Roles & System Settings", "Yes", "No", "No"],
                  ].map(([cap, a, m, s]) => (
                    <tr key={cap}>
                      <td className="py-2 pr-4 font-medium">{cap}</td>
                      <td className="py-2 px-4 font-semibold text-emerald-700">{a}</td>
                      <td className="py-2 px-4 font-semibold text-slate-800">{m}</td>
                      <td className="py-2 px-4 text-slate-600">{s}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* System Config Tab */}
      {tab === "integrations" && (
        <div className="space-y-5">
          {/* Cloud Database Status & Seed */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 text-[#1a365d]" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Cloud Database &amp; Real-Time Sync
                  </h2>
                  <p className="text-xs text-slate-500">
                    Real-time synchronization active · Current workers: {workers.length}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {permissions.canSeedDemo && (
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={() => void handleSeedDemo()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#d4af37] bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {seeding ? "Loading..." : "Load CoS & Worker Records"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Storage & Email Config Form */}
          <form
            onSubmit={handleSaveIntegrations}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-5"
          >
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Cloud className="h-4 w-4 text-[#1a365d]" />
                Document Vault Storage
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Configure encrypted cloud media storage parameters for worker passports,
                visas, and contracts.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Storage Account Name</label>
                  <input
                    disabled={!permissions.canManageSettings}
                    value={intForm.cloudinaryCloudName}
                    onChange={(e) =>
                      setIntForm({ ...intForm, cloudinaryCloudName: e.target.value })
                    }
                    placeholder="e.g. sponsorpro-docs"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Upload Preset Key</label>
                  <input
                    disabled={!permissions.canManageSettings}
                    value={intForm.cloudinaryUploadPreset}
                    onChange={(e) =>
                      setIntForm({ ...intForm, cloudinaryUploadPreset: e.target.value })
                    }
                    placeholder="e.g. sponsorpro_unsigned"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Target Folder</label>
                  <input
                    disabled={!permissions.canManageSettings}
                    value={intForm.cloudinaryFolder}
                    onChange={(e) =>
                      setIntForm({ ...intForm, cloudinaryFolder: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Mail className="h-4 w-4 text-[#1a365d]" />
                    Automated Email Alert Engine
                  </h3>
                  <p className="text-xs text-slate-500">
                    Server-side transactional email credentials are encrypted and never
                    exposed to browser clients.
                  </p>
                </div>
                <StatusBadge label="Email Service Active" tone="emerald" />
              </div>

              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Sender Name</label>
                  <input
                    disabled={!permissions.canManageSettings}
                    value={intForm.brevoSenderName}
                    onChange={(e) =>
                      setIntForm({ ...intForm, brevoSenderName: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Verified Sender Email</label>
                  <input
                    type="email"
                    disabled={!permissions.canManageSettings}
                    value={intForm.brevoSenderEmail}
                    onChange={(e) =>
                      setIntForm({ ...intForm, brevoSenderEmail: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Compliance CC Email</label>
                  <input
                    type="email"
                    disabled={!permissions.canManageSettings}
                    value={intForm.brevoComplianceCcEmail}
                    onChange={(e) =>
                      setIntForm({ ...intForm, brevoComplianceCcEmail: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
              </div>

              {/* Automated Threshold Toggles */}
              <div className="mt-4 flex flex-wrap gap-4">
                {(
                  [
                    ["days90", "90-Day Reminder"],
                    ["days60", "60-Day Reminder"],
                    ["days30", "30-Day Reminder"],
                    ["days7", "7-Day Critical Alert"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700"
                  >
                    <input
                      type="checkbox"
                      disabled={!permissions.canManageSettings}
                      checked={Boolean(intForm.autoThresholds?.[key])}
                      onChange={(e) =>
                        setIntForm({
                          ...intForm,
                          autoThresholds: {
                            ...intForm.autoThresholds,
                            [key]: e.target.checked,
                          },
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
                    />
                    {label}
                  </label>
                ))}
              </div>

              {/* Live Connectivity Test */}
              <div className="mt-4 flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center">
                <input
                  type="email"
                  value={testEmailAddr}
                  onChange={(e) => setTestEmailAddr(e.target.value)}
                  placeholder="Optional: test recipient email..."
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={testingEmail}
                  onClick={() => void handleTestEmailService()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#d4af37]" />
                  {testingEmail ? "Verifying..." : "Verify Email Service"}
                </button>
              </div>
              {emailHealth && (
                <p className="mt-2 text-xs font-medium text-slate-700">{emailHealth}</p>
              )}
            </div>

            {permissions.canManageSettings && (
              <div className="flex justify-end border-t border-slate-200 pt-4">
                <button
                  type="submit"
                  disabled={savingInt}
                  className="rounded-xl bg-[#1a365d] px-5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
                >
                  {savingInt ? "Saving..." : "Save System Settings"}
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Audit Logs Tab */}
      {tab === "audit" && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <input
                type="search"
                value={auditSearch}
                onChange={(e) => {
                  setAuditSearch(e.target.value);
                  setAuditPage(1);
                }}
                placeholder="Search actor, entity, details..."
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-[#1a365d] focus:bg-white focus:outline-none"
              />
              <select
                value={auditActionFilter}
                onChange={(e) => {
                  setAuditActionFilter(e.target.value);
                  setAuditPage(1);
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="All">All Actions</option>
                {[
                  "CREATE",
                  "UPDATE",
                  "DELETE",
                  "APPROVE",
                  "REJECT",
                  "UPLOAD",
                  "DISPATCH_ALERT",
                  "EXPORT",
                  "ROLE_CHANGE",
                  "SEED",
                  "LOGIN",
                ].map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap items-center gap-2">
                {(auditSearch || auditActionFilter !== "All") && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditSearch("");
                      setAuditActionFilter("All");
                      setAuditPage(1);
                    }}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#1a365d] hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5 text-[#d4af37]" />
                  Export CSV
                </button>
                {permissions.canManageUsers &&
                  partitionAuditLogsByCutoff(auditLogs, orgSettings.auditClearedBefore, false)
                    .visible.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setClearAuditConfirmOpen(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear Audit Logs
                    </button>
                  )}
              </div>
            </div>

            {archivedCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <Archive className="h-4 w-4 shrink-0 text-[#1a365d]" />
                  <span>
                    {showArchivedAudit
                      ? `Showing all logs including ${archivedCount} archived record${archivedCount === 1 ? "" : "s"}.`
                      : `${archivedCount} earlier audit record${archivedCount === 1 ? "" : "s"} cleared from active view (immutable compliance archive retained).`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowArchivedAudit((v) => !v);
                      setAuditPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-100"
                  >
                    {showArchivedAudit ? "Hide Archived" : "Show Archived"}
                  </button>
                  {permissions.canManageUsers && (
                    <button
                      type="button"
                      onClick={() => void handleRestoreAuditView()}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Restore All
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            {paginatedAudit.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                <Shield className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 font-semibold text-slate-800">No active audit logs in view</p>
                <p className="mt-1">
                  New compliance actions appear automatically here in real time.
                </p>
              </div>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/90">
                      <tr>
                        <th className="px-4 py-3">
                          <SortHeader
                            label="Timestamp"
                            field="createdAt"
                            sortField={auditSortField}
                            sortDir={auditSortDir}
                            onSort={(f) => {
                              if (auditSortField === f)
                                setAuditSortDir((d) => (d === "asc" ? "desc" : "asc"));
                              else {
                                setAuditSortField(f);
                                setAuditSortDir("desc");
                              }
                            }}
                          />
                        </th>
                        <th className="px-4 py-3">
                          <SortHeader
                            label="Actor"
                            field="actorName"
                            sortField={auditSortField}
                            sortDir={auditSortDir}
                            onSort={(f) => {
                              if (auditSortField === f)
                                setAuditSortDir((d) => (d === "asc" ? "desc" : "asc"));
                              else {
                                setAuditSortField(f);
                                setAuditSortDir("asc");
                              }
                            }}
                          />
                        </th>
                        <th className="px-4 py-3">
                          <SortHeader
                            label="Action"
                            field="action"
                            sortField={auditSortField}
                            sortDir={auditSortDir}
                            onSort={(f) => {
                              if (auditSortField === f)
                                setAuditSortDir((d) => (d === "asc" ? "desc" : "asc"));
                              else {
                                setAuditSortField(f);
                                setAuditSortDir("asc");
                              }
                            }}
                          />
                        </th>
                        <th className="px-4 py-3 font-semibold text-slate-600">Target</th>
                        <th className="px-4 py-3 font-semibold text-slate-600">Details</th>
                        <th className="px-4 py-3 text-right font-semibold text-slate-600">View</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedAudit.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3 whitespace-nowrap text-slate-500 tabular-nums">
                            {formatDateTime(l.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{l.actorName}</div>
                            <div className="text-[11px] text-slate-500">{l.actorRole}</div>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge label={l.action} dot={false} />
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-medium text-slate-800">{l.entityName}</span>
                            <span className="ml-1.5 text-[11px] text-slate-400">
                              ({l.entityType})
                            </span>
                          </td>
                          <td className="px-4 py-3 max-w-md truncate text-slate-600">{l.details}</td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setViewAuditLog(l)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                              title={`Inspect audit event ${l.entityName}`}
                              aria-label={`Inspect audit event ${l.entityName}`}
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="divide-y divide-slate-200 md:hidden">
                  {paginatedAudit.map((l) => (
                    <div key={l.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge label={l.action} dot={false} />
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatDateTime(l.createdAt)}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900">
                        {l.entityName}{" "}
                        <span className="font-normal text-slate-400">({l.entityType})</span>
                      </div>
                      <p className="text-slate-600 line-clamp-2">{l.details}</p>
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="text-[11px] text-slate-500">
                          By {l.actorName} ({l.actorRole})
                        </span>
                        <button
                          type="button"
                          onClick={() => setViewAuditLog(l)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#1a365d]"
                        >
                          <Eye className="h-3 w-3" />
                          Details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            <Pagination
              page={auditPage}
              pageSize={auditPageSize}
              totalItems={filteredAudit.length}
              onPageChange={setAuditPage}
              onPageSizeChange={setAuditPageSize}
            />
          </div>
        </div>
      )}

      {/* Edit Team Member Modal */}
      <Modal
        open={Boolean(editingMember)}
        onClose={() => !savingMember && setEditingMember(null)}
        size="md"
        title={editingMember ? `Edit Team Member · ${editingMember.fullName}` : "Edit Team Member"}
        subtitle={editingMember?.email || ""}
      >
        <form onSubmit={handleSaveMember} className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">Full Name *</label>
            <input
              required
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">Department</label>
              <input
                value={memberDept}
                onChange={(e) => setMemberDept(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Phone</label>
              <input
                value={memberPhone}
                onChange={(e) => setMemberPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Role</label>
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Admin">Admin</option>
                <option value="Manager">Manager</option>
                <option value="Staff">Staff</option>
              </select>
            </div>
            <div className="flex items-end pb-1.5">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={memberActive}
                  onChange={(e) => setMemberActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
                />
                Account Active
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setEditingMember(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingMember}
              className="rounded-xl bg-[#1a365d] px-4 py-2 font-semibold text-white hover:bg-[#13294b]"
            >
              {savingMember ? "Saving..." : "Save Member"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Audit Log Detail Modal */}
      <Modal
        open={Boolean(viewAuditLog)}
        onClose={() => setViewAuditLog(null)}
        size="md"
        title={viewAuditLog ? `Audit Event · ${viewAuditLog.entityName}` : "Audit Event"}
        subtitle={viewAuditLog ? formatDateTime(viewAuditLog.createdAt) : ""}
      >
        {viewAuditLog && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <StatusBadge label={viewAuditLog.action} dot={false} />
              <StatusBadge label={viewAuditLog.entityType} dot={false} tone="navy" />
              <StatusBadge label={viewAuditLog.actorRole} dot={false} />
            </div>
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-2">
              <div>
                <span className="text-slate-400">Actor: </span>
                <strong className="text-slate-900">{viewAuditLog.actorName}</strong>
              </div>
              <div>
                <span className="text-slate-400">Email: </span>
                <span className="text-slate-700">{viewAuditLog.actorEmail}</span>
              </div>
              <div>
                <span className="text-slate-400">Entity ID: </span>
                <span className="font-mono text-slate-700">{viewAuditLog.entityId}</span>
              </div>
              <div>
                <span className="text-slate-400">Target: </span>
                <strong className="text-slate-900">{viewAuditLog.entityName}</strong>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Full Details
              </div>
              <p className="mt-1 whitespace-pre-wrap text-slate-700 leading-relaxed">
                {viewAuditLog.details}
              </p>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setViewAuditLog(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteMemberTarget)}
        onClose={() => setDeleteMemberTarget(null)}
        onConfirm={handleConfirmDeleteMember}
        busy={deletingMember}
        title={`Remove Team Account · ${deleteMemberTarget?.fullName || ""}`}
        description={`Remove ${deleteMemberTarget?.fullName || ""} (${deleteMemberTarget?.email || ""}) from the team directory?`}
        confirmLabel="Remove Member"
      />

      <ConfirmDialog
        open={clearAuditConfirmOpen}
        onClose={() => setClearAuditConfirmOpen(false)}
        onConfirm={handleClearAuditView}
        busy={clearingAudit}
        title="Clear Active Audit Log View"
        description="This clears all current audit entries from the active view and archives them for UKVI compliance retention. You can inspect or restore archived records anytime."
        confirmLabel="Clear Active Logs"
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
