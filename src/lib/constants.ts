import type {
  IntegrationSettings,
  OrgSettings,
  QuotaSettings,
  UserRole,
  VisaType,
  ApplicationStage,
  DocumentType,
} from "@/types";

export const PORTAL_BRAND = {
  appName: "UK Visas & Immigration",
  tagline: "Sponsorship Management System",
  companyName: "UK Visas & Immigration",
  legalEntity: "Sponsorship Management System",
  email: "",
  logoPath: "/assets/aistudio/zk-logo_4f704e9f.png",
};

export const DEFAULT_ORG_SETTINGS: OrgSettings = {
  companyName: PORTAL_BRAND.companyName,
  legalEntity: PORTAL_BRAND.legalEntity,
  website: "",
  sponsorLicenceNumber: "275F2XVB8",
  authorisingOfficer: "Authorising Officer",
  contactEmail: "",
  contactPhone: "",
  ukAddress: "",
  intlAddress: "",
  auditClearedBefore: "",
  updatedAt: new Date().toISOString(),
};

export const DEFAULT_QUOTA_SETTINGS: QuotaSettings = {
  definedQuotaTotal: 10,
  undefinedQuotaTotal: 10,
  allocationYear: "2026/2027",
  licenceExpiryDate: "2028-09-30",
  updatedAt: new Date().toISOString(),
};

export function getTotalQuotaCap(quota: QuotaSettings): number {
  if (
    quota.definedQuotaTotal > 0 &&
    quota.definedQuotaTotal === quota.undefinedQuotaTotal
  ) {
    return quota.definedQuotaTotal;
  }
  return quota.definedQuotaTotal + quota.undefinedQuotaTotal;
}

export const DEFAULT_INTEGRATION_SETTINGS: IntegrationSettings = {
  cloudinaryCloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "",
  cloudinaryUploadPreset: process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "",
  cloudinaryFolder: "sponsorpro/documents",
  brevoSenderName: "UK Visas & Immigration",
  brevoSenderEmail: "",
  brevoComplianceCcEmail: "",
  autoThresholds: {
    days90: true,
    days60: true,
    days30: true,
    days7: true,
  },
  updatedAt: new Date().toISOString(),
};

export const VISA_TYPES: VisaType[] = [
  "Global Business Mobility",
  "Seasonal Worker",
  "Scale-up Worker",
  "Health & Care Worker",
  "Graduate Route",
];

export const DOCUMENT_TYPES: DocumentType[] = [
  "Passport",
  "Visa / eVisa / BRP",
  "Certificate of Sponsorship (CoS)",
  "Employment Contract",
  "Right to Work Check",
  "Qualification / English Cert",
  "Other",
];

export const APPLICATION_STAGES: ApplicationStage[] = [
  "Draft",
  "Document Review",
  "CoS Assigned",
  "Submitted to UKVI",
  "Approved",
  "Rejected",
  "Withdrawn",
];

export const BRANCHES = [
  "London HQ (Wimbledon)",
  "London City Office",
  "Cold-Chain Logistics Hub",
  "Peshawar Export Operations",
  "UK Midlands Distribution",
];

export const DEPARTMENTS = [
  "Import & Export Operations",
  "Cold-Chain & Logistics",
  "Quality Assurance & Compliance",
  "Supply Chain & Procurement",
  "Finance & Administration",
  "Warehouse & Fulfilment",
];

export const SOC_CODES = [
  { code: "1133", title: "Purchasing Managers & Directors" },
  { code: "1161", title: "Managers & Directors in Transport & Distribution" },
  { code: "1241", title: "Managers in Storage & Warehousing" },
  { code: "2425", title: "Business & Related Research Professionals" },
  { code: "3542", title: "Business Sales Executives" },
  { code: "3554", title: "Import & Export Customs Specialists" },
  { code: "5434", title: "Food & Quality Control Technicians" },
  { code: "8211", title: "Large Goods Vehicle Drivers (Cold Chain)" },
];

export const EXPIRY_THRESHOLDS = [90, 60, 30, 7] as const;

export const STANDARD_WORKER_SALARY_GBP = 1035;

export function isLegacyTestWorker(w: {
  employeeCode?: string;
  email?: string;
  fullName?: string;
}): boolean {
  const code = (w.employeeCode || "").trim().toUpperCase();
  const email = (w.email || "").trim().toLowerCase();
  const name = (w.fullName || "").trim().toLowerCase();
  return code === "SP-UK-272" || email === "kalj@gmail.com" || name === "alkfjdl;";
}

export function isMuhammadZulKashifWorker(w: {
  employeeCode?: string;
  fullName?: string;
  email?: string;
  cosNumber?: string;
}): boolean {
  const code = (w.employeeCode || "").trim().toUpperCase();
  const name = (w.fullName || "").trim().toLowerCase();
  const email = (w.email || "").trim().toLowerCase();
  const cos = (w.cosNumber || "").trim().toUpperCase();
  return (
    cos === "C5602B395" ||
    code === "SP-UK-103" ||
    name === "muhammad zul kashif" ||
    email === "zul.kashif@company-staff.uk"
  );
}

export function isMuhammadZulKashifCos(c: {
  cosNumber?: string;
  workerName?: string;
}): boolean {
  const cos = (c.cosNumber || "").trim().toUpperCase();
  const name = (c.workerName || "").trim().toLowerCase();
  return cos === "C5602B395" || name === "muhammad zul kashif";
}

export function isCoreExpansionCosNumber(cosNumber?: string): boolean {
  const cos = (cosNumber || "").trim().toUpperCase();
  return cos === "C5572D962" || cos === "C5591A284" || cos === "C5602B395";
}

export const CORE_EXPANSION_RECORDS = [
  {
    employeeCode: "SP-UK-101",
    fullName: "Ijaz Ahmed",
    email: "ijaz.ahmed@company-staff.uk",
    phone: "+44 7700 900101",
    nationality: "Pakistan",
    dateOfBirth: "1988-05-14",
    passportNumber: "PK5572962",
    passportExpiry: "2030-05-14",
    visaType: "Global Business Mobility" as const,
    visaNumber: "UKVI-GBM-5572D962",
    visaStatus: "Active" as const,
    visaIssueDate: "2026-11-07",
    visaExpiry: "2028-11-06",
    cosNumber: "C5572D962",
    cosType: "Defined" as const,
    cosStatus: "Assigned" as const,
    cosIssueDate: "2026-11-07",
    cosExpiryDate: "2027-02-05",
    jobTitle: "Senior Manager",
    socCode: "1133",
    salaryGbp: STANDARD_WORKER_SALARY_GBP,
    branch: "London HQ (Wimbledon)",
    department: "Import & Export Operations",
    notes: "Expansion Worker (Global Business Mobility) · Assigned On 07 November 2026.",
  },
  {
    employeeCode: "SP-UK-102",
    fullName: "Zahoor Khan",
    email: "zahoor.khan@company-staff.uk",
    phone: "+44 7700 900102",
    nationality: "Pakistan",
    dateOfBirth: "1985-03-10",
    passportNumber: "PK5591284",
    passportExpiry: "2031-03-10",
    visaType: "Global Business Mobility" as const,
    visaNumber: "UKVI-GBM-5591A284",
    visaStatus: "Active" as const,
    visaIssueDate: "2026-11-30",
    visaExpiry: "2028-11-29",
    cosNumber: "C5591A284",
    cosType: "Defined" as const,
    cosStatus: "Assigned" as const,
    cosIssueDate: "2026-11-30",
    cosExpiryDate: "2027-02-28",
    jobTitle: "Director",
    socCode: "1133",
    salaryGbp: STANDARD_WORKER_SALARY_GBP,
    branch: "London HQ (Wimbledon)",
    department: "Import & Export Operations",
    notes: "Expansion Worker (Global Business Mobility) · Assigned On 30 November 2026.",
  },
  {
    employeeCode: "SP-UK-103",
    fullName: "Muhammad Zul Kashif",
    email: "zul.kashif@company-staff.uk",
    phone: "+44 7700 900103",
    nationality: "Pakistan",
    dateOfBirth: "1989-08-22",
    passportNumber: "PK5602395",
    passportExpiry: "2030-08-22",
    visaType: "Global Business Mobility" as const,
    visaNumber: "UKVI-GBM-5602B395",
    visaStatus: "Active" as const,
    visaIssueDate: "2026-11-30",
    visaExpiry: "2028-11-29",
    cosNumber: "C5602B395",
    cosType: "Defined" as const,
    cosStatus: "Assigned" as const,
    cosIssueDate: "2026-11-30",
    cosExpiryDate: "2027-02-28",
    jobTitle: "Director",
    socCode: "1161",
    salaryGbp: STANDARD_WORKER_SALARY_GBP,
    branch: "London City Office",
    department: "Import & Export Operations",
    notes: "Expansion Worker (Global Business Mobility) · Assigned On 30 November 2026.",
  },
];

export function normalizeVisaRoute(route?: string): VisaType {
  if (!route || route === "Skilled Worker") {
    return "Global Business Mobility";
  }
  return (VISA_TYPES.includes(route as VisaType)
    ? route
    : "Global Business Mobility") as VisaType;
}

export function normalizeBrandPrefix(code?: string, prefix = "SP-"): string {
  if (!code) return "";
  if (code.startsWith("ZKB-")) return `${prefix}${code.slice(4)}`;
  if (code.startsWith("APP-ZKB-")) return `APP-${prefix}${code.slice(8)}`;
  return code;
}

export function sanitizeOrgSettings(raw: OrgSettings): OrgSettings {
  const hasZkName = (v?: string) =>
    Boolean(v && /\bzk\b|zk\s*brother/i.test(v));
  const legacySite = (raw.website || "").toLowerCase().includes("zkbrothers");
  const legacyMail =
    (raw.contactEmail || "").toLowerCase() === "zkbrotherimportexport@gmail.com";
  const legacyPhone = (raw.contactPhone || "").trim() === "+92 320 9813997";
  const legacyLicence =
    !raw.sponsorLicenceNumber || raw.sponsorLicenceNumber === "ZK-UKVI-948201";

  return {
    ...raw,
    companyName:
      hasZkName(raw.companyName) || raw.companyName === "SponsorPro"
        ? PORTAL_BRAND.companyName
        : raw.companyName,
    legalEntity: hasZkName(raw.legalEntity) ? PORTAL_BRAND.legalEntity : raw.legalEntity,
    website: legacySite ? "" : raw.website,
    sponsorLicenceNumber: legacyLicence ? "275F2XVB8" : raw.sponsorLicenceNumber,
    authorisingOfficer:
      !raw.authorisingOfficer || raw.authorisingOfficer === "Zahoor Khan"
        ? "Authorising Officer"
        : raw.authorisingOfficer,
    contactEmail: legacyMail ? "" : raw.contactEmail,
    contactPhone: legacyPhone ? "" : raw.contactPhone,
    ukAddress: (raw.ukAddress || "").includes("Highlands House") ? "" : raw.ukAddress,
    intlAddress: (raw.intlAddress || "").includes("Deans Trade Center")
      ? ""
      : raw.intlAddress,
  };
}

export function sanitizeQuotaSettings(raw: QuotaSettings): QuotaSettings {
  if (raw.definedQuotaTotal === 25 && raw.undefinedQuotaTotal === 15) {
    return {
      ...raw,
      definedQuotaTotal: 10,
      undefinedQuotaTotal: 10,
    };
  }
  return raw;
}

export function sanitizeLegacyAuditText(text?: string): string {
  if (!text) return "";
  return text
    .replace(/\bAPP-ZKB-/gi, "APP-SP-")
    .replace(/\bZKB-/gi, "SP-")
    .replace(/Skilled Worker/gi, "Global Business Mobility")
    .replace(/zkbrotherimportexport(@gmail\.com)?/gi, "Administrator")
    .replace(/ZK\s*Brothers?/gi, "UK Visas & Immigration")
    .replace(/SponsorPro/gi, "UK Visas & Immigration");
}

export function sanitizeIntegrationSettings(
  raw: IntegrationSettings
): IntegrationSettings {
  const legacyFolder = (raw.cloudinaryFolder || "").includes("zkbrothers");
  const legacySender =
    (raw.brevoSenderName || "").toLowerCase().includes("zk") ||
    (raw.brevoSenderName || "").toLowerCase() === "sponsorpro";
  const legacyEmail =
    (raw.brevoSenderEmail || "").toLowerCase() === "zkbrotherimportexport@gmail.com";
  const legacyCc =
    (raw.brevoComplianceCcEmail || "").toLowerCase() === "zkbrotherimportexport@gmail.com";
  return {
    ...raw,
    cloudinaryFolder: legacyFolder ? "sponsorpro/documents" : raw.cloudinaryFolder,
    brevoSenderName: legacySender ? "UK Visas & Immigration" : raw.brevoSenderName,
    brevoSenderEmail: legacyEmail ? "" : raw.brevoSenderEmail,
    brevoComplianceCcEmail: legacyCc ? "" : raw.brevoComplianceCcEmail,
  };
}

export interface RolePermissions {
  canViewAll: boolean;
  canCreateEditWorkers: boolean;
  canDeleteWorkers: boolean;
  canUploadDocuments: boolean;
  canDeleteDocuments: boolean;
  canManageCos: boolean;
  canVerifyCosPayments: boolean;
  canAdjustQuota: boolean;
  canCreateApplications: boolean;
  canApproveApplications: boolean;
  canDispatchAlerts: boolean;
  canExportReports: boolean;
  canManageSettings: boolean;
  canManageUsers: boolean;
  canSeedDemo: boolean;
}

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  Admin: {
    canViewAll: true,
    canCreateEditWorkers: true,
    canDeleteWorkers: true,
    canUploadDocuments: true,
    canDeleteDocuments: true,
    canManageCos: true,
    canVerifyCosPayments: true,
    canAdjustQuota: true,
    canCreateApplications: true,
    canApproveApplications: true,
    canDispatchAlerts: true,
    canExportReports: true,
    canManageSettings: true,
    canManageUsers: true,
    canSeedDemo: true,
  },
  Manager: {
    canViewAll: true,
    canCreateEditWorkers: true,
    canDeleteWorkers: true,
    canUploadDocuments: true,
    canDeleteDocuments: true,
    canManageCos: true,
    canVerifyCosPayments: true,
    canAdjustQuota: true,
    canCreateApplications: true,
    canApproveApplications: true,
    canDispatchAlerts: true,
    canExportReports: true,
    canManageSettings: false,
    canManageUsers: false,
    canSeedDemo: false,
  },
  Staff: {
    canViewAll: true,
    canCreateEditWorkers: true,
    canDeleteWorkers: true,
    canUploadDocuments: true,
    canDeleteDocuments: true,
    canManageCos: true,
    canVerifyCosPayments: true,
    canAdjustQuota: false,
    canCreateApplications: true,
    canApproveApplications: false,
    canDispatchAlerts: true,
    canExportReports: true,
    canManageSettings: false,
    canManageUsers: false,
    canSeedDemo: false,
  },
};

export function getPermissions(role?: UserRole | null): RolePermissions {
  return ROLE_PERMISSIONS[role || "Staff"];
}
