export type UserRole = "Admin" | "Manager" | "Staff";

export interface TeamUser {
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  department: string;
  phone: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type VisaStatus =
  | "Active"
  | "Expiring Soon"
  | "Expired"
  | "Pending Renewal"
  | "Suspended";

export type VisaType =
  | "Global Business Mobility"
  | "Seasonal Worker"
  | "Scale-up Worker"
  | "Health & Care Worker"
  | "Graduate Route";

export interface Worker {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  nationality: string;
  dateOfBirth: string;
  passportNumber: string;
  passportExpiry: string;
  visaType: VisaType;
  visaNumber: string;
  visaStatus: VisaStatus;
  visaIssueDate: string;
  visaExpiry: string;
  cosNumber: string;
  cosId: string;
  jobTitle: string;
  socCode: string;
  salaryGbp: number;
  salaryStandardized1035?: boolean;
  branch: string;
  department: string;
  rightToWorkVerified: boolean;
  remindersSent: Record<string, string>;
  notes: string;
  createdBy: string;
  updatedBy?: string;
  updatedByName?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archivedCosNumber?: string;
  archivedCosId?: string;
  zahoorRestored20261217?: boolean;
  zulDirectorMigrated20261218?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type DocumentType =
  | "Passport"
  | "Visa / eVisa / BRP"
  | "Certificate of Sponsorship (CoS)"
  | "Employment Contract"
  | "Right to Work Check"
  | "Qualification / English Cert"
  | "Other";

export interface WorkerDocument {
  id: string;
  workerId: string;
  workerName: string;
  docType: DocumentType;
  fileName: string;
  publicId: string;
  secureUrl: string;
  format: string;
  bytes: number;
  resourceType: string;
  expiryDate: string;
  verified: boolean;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
  notes: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
}

export type CosType = "Defined" | "Undefined";

export type CosStatus =
  | "Draft"
  | "Available"
  | "Assigned"
  | "Used"
  | "Expired"
  | "Withdrawn";

export type CosPaymentStatus = "Pending" | "Paid" | "Failed" | "Refunded";

export type ProofVerificationStatus =
  | "Not Submitted"
  | "Pending Review"
  | "Verified"
  | "Rejected";

export type CosFeeCategory =
  | "Base CoS Fee"
  | "Per-Year Surcharge"
  | "Optional Service"
  | "Admin / Processing";

export type CosPaymentMethodType =
  | "Bank Transfer"
  | "Card Payment"
  | "Portal / Account"
  | "Other";

export type CosPaymentMethod = string;

export type CosSponsorSize = "Small / Charitable" | "Medium / Large";

export type CosFeeTier =
  | "Worker / GBM (£525)"
  | "Temporary / Seasonal (£55)"
  | "Custom";

export interface ConfigurableFeeItem {
  id: string;
  code: string;
  name: string;
  description: string;
  category: CosFeeCategory;
  amountGbp: number;
  appliesToCosType: "All" | "Defined" | "Undefined";
  perYear: boolean;
  optional: boolean;
  active: boolean;
  sortOrder: number;
}

export interface ConfigurablePaymentMethod {
  id: string;
  name: string;
  methodType: CosPaymentMethodType;
  instructions: string;
  accountDetails: string;
  referencePrefix: string;
  requiresProof: boolean;
  active: boolean;
}

export interface CosPaymentConfigSettings {
  currency: "GBP";
  requireAdminVerificationForPaid: boolean;
  receiptIssuerNote: string;
  feeItems: ConfigurableFeeItem[];
  paymentMethods: ConfigurablePaymentMethod[];
  default1035Migrated?: boolean;
  updatedAt: string;
}

export interface CosFeeLineItem {
  feeId: string;
  name: string;
  category: CosFeeCategory;
  unitAmountGbp: number;
  quantity: number;
  totalGbp: number;
  perYear: boolean;
  optional: boolean;
}

export interface CosPaymentTransaction {
  id: string;
  cosId: string;
  cosNumber: string;
  applicationId?: string;
  applicationRef?: string;
  workerId?: string;
  workerName?: string;
  receiptNumber: string;
  paymentReference: string;
  paymentMethodId: string;
  paymentMethodName: string;
  paymentStatus: CosPaymentStatus;
  proofStatus: ProofVerificationStatus;
  proofUrl: string;
  proofFileName: string;
  proofPublicId?: string;
  feeLineItems: CosFeeLineItem[];
  totalPayableGbp: number;
  amountPaidGbp: number;
  outstandingBalanceGbp: number;
  payerName: string;
  cardLast4?: string;
  submissionNote: string;
  verificationNote: string;
  rejectionReason?: string;
  verificationConfirmed: boolean;
  submittedBy: string;
  submittedByName: string;
  submittedAt: string;
  verifiedBy?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  default1035PaidMigrated?: boolean;
  updatedAt: string;
}

export interface CosAllocation {
  id: string;
  cosNumber: string;
  cosType: CosType;
  status: CosStatus;
  workerId: string;
  workerName: string;
  jobTitle: string;
  socCode: string;
  salaryGbp: number;
  salaryStandardized1035?: boolean;
  branch: string;
  issueDate: string;
  expiryDate: string;
  workStartDate: string;
  workEndDate: string;
  assignedBy: string;
  createdBy?: string;
  updatedBy?: string;
  notes: string;
  paymentStatus?: CosPaymentStatus;
  feeTier?: CosFeeTier;
  sponsorSize?: CosSponsorSize;
  iscDurationYears?: number;
  iscExempt?: boolean;
  priorityService?: boolean;
  cosFeeGbp?: number;
  iscFeeGbp?: number;
  priorityFeeGbp?: number;
  paymentAmountGbp?: number;
  amountPaidGbp?: number;
  outstandingBalanceGbp?: number;
  selectedFeeIds?: string[];
  feeLineItems?: CosFeeLineItem[];
  paymentMethodId?: string;
  paymentMethod?: CosPaymentMethod | "";
  paymentReference?: string;
  payerName?: string;
  cardLast4?: string;
  paymentNotes?: string;
  proofUrl?: string;
  proofFileName?: string;
  proofPublicId?: string;
  proofStatus?: ProofVerificationStatus;
  verificationNote?: string;
  rejectionReason?: string;
  verifiedBy?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  latestTransactionId?: string;
  receiptNumber?: string;
  paidAt?: string;
  paidBy?: string;
  paidByName?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archivedPreviousStatus?: CosStatus;
  archivedWorkerId?: string;
  archivedWorkerName?: string;
  default1035PaidMigrated?: boolean;
  zulDirectorMigrated20261218?: boolean;
  coreDefinedCosMigrated20261218?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ApplicationStage =
  | "Draft"
  | "Document Review"
  | "CoS Assigned"
  | "Submitted to UKVI"
  | "Approved"
  | "Rejected"
  | "Withdrawn";

export type ApplicationPriority = "Standard" | "Priority" | "Super Priority";

export interface ApplicationChecklist {
  passportVerified: boolean;
  cosAssigned: boolean;
  contractSigned: boolean;
  englishMet: boolean;
  salaryCompliant: boolean;
  maintenanceMet: boolean;
}

export interface StageEvent {
  stage: ApplicationStage;
  actorName: string;
  actorRole: UserRole;
  note: string;
  timestamp: string;
}

export interface ApplicationRecord {
  id: string;
  referenceNumber: string;
  workerId: string;
  workerName: string;
  workerEmail: string;
  visaRoute: VisaType;
  applicationType: "New Entry Clearance" | "Visa Extension" | "Change of Employment" | "Dependent Visa";
  cosNumber: string;
  priority: ApplicationPriority;
  status: ApplicationStage;
  targetDate: string;
  submittedDate: string;
  decisionDate: string;
  assignedOfficer: string;
  checklist: ApplicationChecklist;
  reviewNotes: string;
  stageHistory: StageEvent[];
  createdBy: string;
  updatedBy?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archivedPreviousStatus?: ApplicationStage;
  createdAt: string;
  updatedAt: string;
}

export type AlertThreshold =
  | "90d"
  | "60d"
  | "30d"
  | "7d"
  | "expired"
  | "manual"
  | "application";

export interface AlertRecord {
  id: string;
  workerId: string;
  workerName: string;
  recipientEmail: string;
  ccEmail: string;
  threshold: AlertThreshold;
  daysRemaining: number | null;
  subject: string;
  messagePreview: string;
  channel: "Email" | "Email (Brevo)" | "In-App";
  status: "Sent" | "Failed" | "Acknowledged";
  messageId: string;
  errorMessage: string;
  sentBy: string;
  sentByName: string;
  read: boolean;
  createdAt: string;
}

export type AuditAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "RESTORE"
  | "APPROVE"
  | "REJECT"
  | "UPLOAD"
  | "DISPATCH_ALERT"
  | "EXPORT"
  | "SEED"
  | "ROLE_CHANGE"
  | "LOGIN";

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  action: AuditAction;
  entityType:
    | "Worker"
    | "Document"
    | "CoS"
    | "Application"
    | "Alert"
    | "Settings"
    | "User"
    | "Report"
    | "System";
  entityId: string;
  entityName: string;
  details: string;
  createdAt: string;
}

export interface OrgSettings {
  companyName: string;
  legalEntity: string;
  website: string;
  sponsorLicenceNumber: string;
  authorisingOfficer: string;
  contactEmail: string;
  contactPhone: string;
  ukAddress: string;
  intlAddress: string;
  auditClearedBefore?: string;
  updatedAt: string;
}

export interface QuotaSettings {
  definedQuotaTotal: number;
  undefinedQuotaTotal: number;
  allocationYear: string;
  licenceExpiryDate: string;
  updatedAt: string;
}

export interface IntegrationSettings {
  cloudinaryCloudName: string;
  cloudinaryUploadPreset: string;
  cloudinaryFolder: string;
  brevoSenderName: string;
  brevoSenderEmail: string;
  brevoComplianceCcEmail: string;
  autoThresholds: {
    days90: boolean;
    days60: boolean;
    days30: boolean;
    days7: boolean;
  };
  updatedAt: string;
}
