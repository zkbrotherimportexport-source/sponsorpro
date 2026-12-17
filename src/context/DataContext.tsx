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
  normalizeBrandPrefix,
  normalizeVisaRoute,
  sanitizeIntegrationSettings,
  sanitizeLegacyAuditText,
  sanitizeOrgSettings,
  sanitizeQuotaSettings,
} from "@/lib/constants";
import {
  DEFAULT_COS_PAYMENT_CONFIG,
  normalizeCosPaymentConfig,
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
  documents: WorkerDocument[];
  cosAllocations: CosAllocation[];
  cosTransactions: CosPaymentTransaction[];
  applications: ApplicationRecord[];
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
  const [documents, setDocuments] = useState<WorkerDocument[]>([]);
  const [cosAllocations, setCosAllocations] = useState<CosAllocation[]>([]);
  const [cosTransactions, setCosTransactions] = useState<CosPaymentTransaction[]>([]);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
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
      setDocuments([]);
      setCosAllocations([]);
      setCosTransactions([]);
      setApplications([]);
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
          setWorkers(
            rows.map((w) => ({
              ...w,
              employeeCode: normalizeBrandPrefix(w.employeeCode, "SP-"),
              visaType: normalizeVisaRoute(w.visaType),
            }))
          );
          setSyncing(false);
        },
        handleErr
      ),
      subscribeCollection<WorkerDocument>(
        "documents",
        "uploadedAt",
        setDocuments,
        handleErr
      ),
      subscribeCollection<CosAllocation>(
        "cosAllocations",
        "updatedAt",
        setCosAllocations,
        handleErr
      ),
      subscribeCollection<CosPaymentTransaction>(
        "cosTransactions",
        "submittedAt",
        setCosTransactions,
        () => {
          // Non-fatal if collection rules haven't been updated on remote project yet
        }
      ),
      subscribeCollection<ApplicationRecord>(
        "applications",
        "updatedAt",
        (rows) => {
          setApplications(
            rows.map((a) => ({
              ...a,
              referenceNumber: normalizeBrandPrefix(a.referenceNumber, "SP-"),
              visaRoute: normalizeVisaRoute(a.visaRoute),
            }))
          );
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
        documents,
        cosAllocations,
        cosTransactions,
        applications,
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
