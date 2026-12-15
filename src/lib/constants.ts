import type {
  IntegrationSettings,
  OrgSettings,
  QuotaSettings,
  UserRole,
  VisaType,
  ApplicationStage,
  DocumentType,
} from "@/types";

export const ZK_BRAND = {
  appName: "SponsorPro",
  tagline: "Visa, CoS & Workforce Compliance Suite",
  companyName: "ZK Brothers",
  legalEntity: "ZK Brothers Import Export Ltd",
  website: "https://zkbrothers.uk",
  founder: "Zahoor Khan",
  email: "zkbrotherimportexport@gmail.com",
  phone: "+92 320 9813997",
  ukAddress: "Highlands House, 165–177 The Broadway, Wimbledon, London, SW19 1NE, United Kingdom",
  intlAddress: "UG-466, Deans Trade Center, Peshawar Cantt, Pakistan",
  logoPath: "/images/zk-logo.png",
};

export const DEFAULT_ORG_SETTINGS: OrgSettings = {
  companyName: ZK_BRAND.companyName,
  legalEntity: ZK_BRAND.legalEntity,
  website: ZK_BRAND.website,
  sponsorLicenceNumber: "ZK-UKVI-948201",
  authorisingOfficer: ZK_BRAND.founder,
  contactEmail: ZK_BRAND.email,
  contactPhone: ZK_BRAND.phone,
  ukAddress: ZK_BRAND.ukAddress,
  intlAddress: ZK_BRAND.intlAddress,
  updatedAt: new Date().toISOString(),
};

export const DEFAULT_QUOTA_SETTINGS: QuotaSettings = {
  definedQuotaTotal: 25,
  undefinedQuotaTotal: 15,
  allocationYear: "2026/2027",
  licenceExpiryDate: "2028-09-30",
  updatedAt: new Date().toISOString(),
};

export const DEFAULT_INTEGRATION_SETTINGS: IntegrationSettings = {
  cloudinaryCloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "",
  cloudinaryUploadPreset: process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "",
  cloudinaryFolder: "zkbrothers/sponsorpro-documents",
  brevoSenderName: "ZK Brothers SponsorPro",
  brevoSenderEmail: ZK_BRAND.email,
  brevoComplianceCcEmail: ZK_BRAND.email,
  autoThresholds: {
    days90: true,
    days60: true,
    days30: true,
    days7: true,
  },
  updatedAt: new Date().toISOString(),
};

export const VISA_TYPES: VisaType[] = [
  "Skilled Worker",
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

export interface RolePermissions {
  canViewAll: boolean;
  canCreateEditWorkers: boolean;
  canDeleteWorkers: boolean;
  canUploadDocuments: boolean;
  canDeleteDocuments: boolean;
  canManageCos: boolean;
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
    canDeleteWorkers: false,
    canUploadDocuments: true,
    canDeleteDocuments: false,
    canManageCos: false,
    canAdjustQuota: false,
    canCreateApplications: true,
    canApproveApplications: false,
    canDispatchAlerts: false,
    canExportReports: true,
    canManageSettings: false,
    canManageUsers: false,
    canSeedDemo: false,
  },
};

export function getPermissions(role?: UserRole | null): RolePermissions {
  return ROLE_PERMISSIONS[role || "Staff"];
}
