"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useAuth } from "./AuthContext";
import {
  subscribeCollection,
  subscribeSettingsDoc,
  syncAndMigrateComplianceWorkspace,
} from "@/lib/firebase/firestore-service";
import {
  DEFAULT_INTEGRATION_SETTINGS,
  DEFAULT_ORG_SETTINGS,
  DEFAULT_QUOTA_SETTINGS,
  isCoreExpansionCosNumber,
  isLegacyTestWorker,
  isMuhammadZulKashifCos,
  isMuhammadZulKashifWorker,
  normalizeBrandPrefix,
  normalizeVisaRoute,
  sanitizeIntegrationSettings,
  sanitizeLegacyAuditText,
  sanitizeOrgSettings,
  sanitizeQuotaSettings,
  STANDARD_WORKER_SALARY_GBP,
} from "@/lib/constants";
import {
  DEFAULT_COS_PAYMENT_CONFIG,
  normalizeCosPaymentConfig,
  normalizeLegacyCosPaymentRecord,
  normalizeLegacyCosTxRecord,
} from "@/lib/cos-payment";
import type {
  AlertRecord,
  ApplicationRecord,
  AuditLog,
  CosAllocation,
  CosPaymentConfigSettings,
  CosPaymentTransaction,
  IntegrationSettings,
  OrgSettings,
  QuotaSettings,
  TeamUser,
  Worker,
  WorkerDocument,
} from "@/types";

interface DataContextValue {
  workers: Worker[];
  archivedWorkers: Worker[];
  documents: WorkerDocument[];
  archivedDocuments: WorkerDocument[];
  cosAllocations: CosAllocation[];
  archivedCosAllocations: CosAllocation[];
  cosTransactions: CosPaymentTransaction[];
  applications: ApplicationRecord[];
  archivedApplications: ApplicationRecord[];
  alerts: AlertRecord[];
  auditLogs: AuditLog[];
  teamUsers: TeamUser[];
  orgSettings: OrgSettings;
  quotaSettings: QuotaSettings;
  integrationSettings: IntegrationSettings;
  cosPaymentConfig: CosPaymentConfigSettings;
  syncing: boolean;
  syncError: string | null;
  globalSearch: string;
  setGlobalSearch: (val: string) => void;
  retrySync: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { firebaseUser, profile } = useAuth();
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [archivedWorkers, setArchivedWorkers] = useState<Worker[]>([]);
  const [documents, setDocuments] = useState<WorkerDocument[]>([]);
  const [archivedDocuments, setArchivedDocuments] = useState<WorkerDocument[]>([]);
  const [cosAllocations, setCosAllocations] = useState<CosAllocation[]>([]);
  const [archivedCosAllocations, setArchivedCosAllocations] = useState<CosAllocation[]>([]);
  const [cosTransactions, setCosTransactions] = useState<CosPaymentTransaction[]>([]);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [archivedApplications, setArchivedApplications] = useState<ApplicationRecord[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [teamUsers, setTeamUsers] = useState<TeamUser[]>([]);
  const [orgSettings, setOrgSettings] = useState<OrgSettings>(DEFAULT_ORG_SETTINGS);
  const [quotaSettings, setQuotaSettings] = useState<QuotaSettings>(DEFAULT_QUOTA_SETTINGS);
  const [integrationSettings, setIntegrationSettings] = useState<IntegrationSettings>(
    DEFAULT_INTEGRATION_SETTINGS
  );
  const [cosPaymentConfig, setCosPaymentConfig] = useState<CosPaymentConfigSettings>(
    DEFAULT_COS_PAYMENT_CONFIG
  );
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [globalSearch, setGlobalSearch] = useState("");
  const [retryCounter, setRetryCounter] = useState(0);
  const migratedUidRef = useRef<string | null>(null);

  const retrySync = useCallback(() => {
    setSyncError(null);
    setRetryCounter((c) => c + 1);
  }, []);

  useEffect(() => {
    if (!firebaseUser || !profile?.active) {
      setWorkers([]);
      setArchivedWorkers([]);
      setDocuments([]);
      setArchivedDocuments([]);
      setCosAllocations([]);
      setArchivedCosAllocations([]);
      setCosTransactions([]);
      setApplications([]);
      setArchivedApplications([]);
      setAlerts([]);
      setAuditLogs([]);
      setTeamUsers([]);
      setSyncing(false);
      migratedUidRef.current = null;
      return;
    }

    setSyncing(true);
    setSyncError(null);

    if (migratedUidRef.current !== profile.uid) {
      migratedUidRef.current = profile.uid;
      void syncAndMigrateComplianceWorkspace({
        uid: profile.uid,
        name: profile.fullName,
        email: profile.email,
        role: profile.role,
      }).catch(() => {
        // Non-fatal: runtime snapshot normalization still protects UI views
      });
    }

    const handleErr = (err: Error) => {
      if (err.message.toLowerCase().includes("insufficient permissions")) {
        setSyncError(
          "Unable to sync records due to account permission restrictions."
        );
      } else {
        setSyncError(err.message);
      }
      setSyncing(false);
    };

    const unsubs = [
      subscribeCollection<Worker>(
        "workers",
        "updatedAt",
        (rows) => {
          const normalized = rows
            .filter((w) => !isLegacyTestWorker(w))
            .map((w) => ({
              ...w,
              employeeCode: normalizeBrandPrefix(w.employeeCode, "SP-"),
              visaType: normalizeVisaRoute(w.visaType),
              ...(isMuhammadZulKashifWorker(w) &&
              !w.zulDirectorMigrated20261218 &&
              (w.jobTitle || "").trim() === "Senior Manager"
                ? { jobTitle: "Director" }
                : {}),
            }));
          setWorkers(normalized.filter((w) => !w.archived));
          setArchivedWorkers(normalized.filter((w) => Boolean(w.archived)));
          setSyncing(false);
        },
        handleErr
      ),
      subscribeCollection<WorkerDocument>(
        "documents",
        "uploadedAt",
        (rows) => {
          setDocuments(rows.filter((d) => !d.archived));
          setArchivedDocuments(rows.filter((d) => Boolean(d.archived)));
        },
        handleErr
      ),
      subscribeCollection<CosAllocation>(
        "cosAllocations",
        "updatedAt",
        (rows) => {
          const normalized = rows
            .filter((c) => (c.cosNumber || "").trim().toUpperCase() !== "ASF")
            .map((c) => {
              const withSalary = !c.salaryStandardized1035
                ? { ...c, salaryGbp: STANDARD_WORKER_SALARY_GBP }
                : c;
              const payNormalized = normalizeLegacyCosPaymentRecord(withSalary);
              const nextCosType =
                isCoreExpansionCosNumber(payNormalized.cosNumber) &&
                !payNormalized.coreDefinedCosMigrated20261218 &&
                payNormalized.cosType === "Undefined"
                  ? ("Defined" as const)
                  : payNormalized.cosType;
              const nextJobTitle =
                isMuhammadZulKashifCos(payNormalized) &&
                !payNormalized.zulDirectorMigrated20261218 &&
                (payNormalized.jobTitle || "").trim() === "Senior Manager"
                  ? "Director"
                  : payNormalized.jobTitle;
              if (
                nextCosType !== payNormalized.cosType ||
                nextJobTitle !== payNormalized.jobTitle
              ) {
                return {
                  ...payNormalized,
                  cosType: nextCosType,
                  jobTitle: nextJobTitle,
                };
              }
              return payNormalized;
            });
          setCosAllocations(normalized.filter((c) => !c.archived));
          setArchivedCosAllocations(normalized.filter((c) => Boolean(c.archived)));
        },
        handleErr
      ),
      subscribeCollection<CosPaymentTransaction>(
        "cosTransactions",
        "submittedAt",
        (rows) => setCosTransactions(rows.map((tx) => normalizeLegacyCosTxRecord(tx))),
        () => {
          // Non-fatal if collection rules haven't been updated on remote project yet
        }
      ),
      subscribeCollection<ApplicationRecord>(
        "applications",
        "updatedAt",
        (rows) => {
          const normalized = rows.map((a) => ({
            ...a,
            referenceNumber: normalizeBrandPrefix(a.referenceNumber, "SP-"),
            visaRoute: normalizeVisaRoute(a.visaRoute),
          }));
          setApplications(normalized.filter((a) => !a.archived));
          setArchivedApplications(normalized.filter((a) => Boolean(a.archived)));
        },
        handleErr
      ),
      subscribeCollection<AlertRecord>(
        "alerts",
        "createdAt",
        setAlerts,
        handleErr
      ),
      subscribeCollection<AuditLog>(
        "auditLogs",
        "createdAt",
        (rows) => {
          setAuditLogs(
            rows.map((l) => ({
              ...l,
              actorName: sanitizeLegacyAuditText(l.actorName),
              entityName: sanitizeLegacyAuditText(l.entityName),
              details: sanitizeLegacyAuditText(l.details),
            }))
          );
        },
        handleErr,
        250
      ),
      subscribeSettingsDoc<OrgSettings>(
        "organization",
        DEFAULT_ORG_SETTINGS,
        (data) => setOrgSettings(sanitizeOrgSettings(data)),
        handleErr
      ),
      subscribeSettingsDoc<QuotaSettings>(
        "quotas",
        DEFAULT_QUOTA_SETTINGS,
        (data) => setQuotaSettings(sanitizeQuotaSettings(data)),
        handleErr
      ),
      subscribeSettingsDoc<IntegrationSettings>(
        "integrations",
        DEFAULT_INTEGRATION_SETTINGS,
        (data) => setIntegrationSettings(sanitizeIntegrationSettings(data)),
        handleErr
      ),
      subscribeSettingsDoc<CosPaymentConfigSettings>(
        "paymentConfig",
        DEFAULT_COS_PAYMENT_CONFIG,
        (data) => setCosPaymentConfig(normalizeCosPaymentConfig(data)),
        () => {}
      ),
    ];

    if (profile.role === "Admin" || profile.role === "Manager") {
      unsubs.push(
        subscribeCollection<TeamUser>(
          "users",
          "createdAt",
          setTeamUsers,
          () => {}
        )
      );
    } else {
      setTeamUsers([profile]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [firebaseUser, profile, retryCounter]);

  return (
    <DataContext.Provider
      value={{
        workers,
        archivedWorkers,
        documents,
        archivedDocuments,
        cosAllocations,
        archivedCosAllocations,
        cosTransactions,
        applications,
        archivedApplications,
        alerts,
        auditLogs,
        teamUsers,
        orgSettings,
        quotaSettings,
        integrationSettings,
        cosPaymentConfig,
        syncing,
        syncError,
        globalSearch,
        setGlobalSearch,
        retrySync,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside DataProvider");
  return ctx;
}
