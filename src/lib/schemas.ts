import { z } from "zod";

export const workerSchema = z.object({
  employeeCode: z.string().trim().min(2, "Employee code is required"),
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
  email: z.string().trim().email("Enter a valid email address"),
  phone: z.string().trim().min(6, "Phone number is required"),
  nationality: z.string().trim().min(2, "Nationality is required"),
  dateOfBirth: z.string().min(4, "Date of birth is required"),
  passportNumber: z.string().trim().min(4, "Passport number is required"),
  passportExpiry: z.string().min(4, "Passport expiry date is required"),
  visaType: z.enum([
    "Global Business Mobility",
    "Seasonal Worker",
    "Scale-up Worker",
    "Health & Care Worker",
    "Graduate Route",
  ]),
  visaNumber: z.string().trim().min(3, "Visa / BRP / eVisa reference is required"),
  visaStatus: z.enum([
    "Active",
    "Expiring Soon",
    "Expired",
    "Pending Renewal",
    "Suspended",
  ]),
  visaIssueDate: z.string().min(4, "Visa issue date is required"),
  visaExpiry: z.string().min(4, "Visa expiry date is required"),
  cosNumber: z.string().trim().optional().default(""),
  cosId: z.string().trim().optional().default(""),
  jobTitle: z.string().trim().min(2, "Job title is required"),
  socCode: z.string().trim().min(4, "4-digit UK SOC code is required"),
  salaryGbp: z.coerce.number().min(0, "Salary must be a positive number"),
  branch: z.string().trim().min(2, "Branch is required"),
  department: z.string().trim().min(2, "Department is required"),
  rightToWorkVerified: z.boolean().default(false),
  notes: z.string().optional().default(""),
});

export const cosSchema = z
  .object({
    cosNumber: z.string().trim().min(5, "CoS reference number is required"),
    cosType: z.enum(["Defined", "Undefined"]),
    status: z.enum([
      "Draft",
      "Available",
      "Assigned",
      "Used",
      "Expired",
      "Withdrawn",
    ]),
    workerId: z.string().optional().default(""),
    workerName: z.string().optional().default(""),
    jobTitle: z.string().trim().min(2, "Job title is required"),
    socCode: z.string().trim().min(4, "SOC code is required"),
    salaryGbp: z.coerce.number().min(0, "Salary must be non-negative"),
    branch: z.string().trim().min(2, "Branch is required"),
    issueDate: z.string().min(4, "Issue date is required"),
    expiryDate: z.string().min(4, "Expiry date is required"),
    workStartDate: z.string().optional().default(""),
    workEndDate: z.string().optional().default(""),
    notes: z.string().optional().default(""),
    paymentStatus: z
      .enum(["Pending", "Paid", "Waived", "Refunded"])
      .optional()
      .default("Pending"),
    feeTier: z
      .enum([
        "Worker / GBM (£525)",
        "Temporary / Seasonal (£55)",
        "Custom",
      ])
      .optional()
      .default("Worker / GBM (£525)"),
    sponsorSize: z
      .enum(["Small / Charitable", "Medium / Large"])
      .optional()
      .default("Small / Charitable"),
    iscDurationYears: z.coerce.number().int().min(0).max(5).optional().default(1),
    iscExempt: z.boolean().optional().default(false),
    priorityService: z.boolean().optional().default(false),
    cosFeeGbp: z.coerce.number().min(0).optional().default(525),
    iscFeeGbp: z.coerce.number().min(0).optional().default(0),
    priorityFeeGbp: z.coerce.number().min(0).optional().default(0),
    paymentAmountGbp: z.coerce.number().min(0).optional().default(525),
    paymentMethod: z
      .enum([
        "",
        "GOV.UK Pay (Card)",
        "Corporate Card",
        "BACS / Bank Transfer",
        "Sponsor Credit Account",
      ])
      .optional()
      .default(""),
    paymentReference: z.string().trim().optional().default(""),
    payerName: z.string().trim().optional().default(""),
    cardLast4: z.string().trim().max(4).optional().default(""),
    paymentNotes: z.string().trim().optional().default(""),
  })
  .superRefine((val, ctx) => {
    if (val.paymentStatus === "Paid") {
      if (!val.paymentMethod) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentMethod"],
          message: "Select a payment method when recording a Paid CoS.",
        });
      }
      if (!val.paymentReference || val.paymentReference.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentReference"],
          message: "Enter a payment reference (at least 3 characters) when Paid.",
        });
      }
    }
  });

export const cosPaymentSchema = z
  .object({
    paymentStatus: z.enum(["Pending", "Paid", "Waived", "Refunded"]),
    feeTier: z.enum([
      "Worker / GBM (£525)",
      "Temporary / Seasonal (£55)",
      "Custom",
    ]),
    sponsorSize: z.enum(["Small / Charitable", "Medium / Large"]),
    iscDurationYears: z.coerce.number().int().min(0).max(5),
    iscExempt: z.boolean(),
    priorityService: z.boolean(),
    cosFeeGbp: z.coerce.number().min(0, "CoS fee must be non-negative"),
    iscFeeGbp: z.coerce.number().min(0, "ISC fee must be non-negative"),
    priorityFeeGbp: z.coerce.number().min(0, "Priority fee must be non-negative"),
    paymentAmountGbp: z.coerce.number().min(0, "Total amount must be non-negative"),
    paymentMethod: z.enum([
      "",
      "GOV.UK Pay (Card)",
      "Corporate Card",
      "BACS / Bank Transfer",
      "Sponsor Credit Account",
    ]),
    paymentReference: z.string().trim().default(""),
    payerName: z.string().trim().default(""),
    cardLast4: z.string().trim().max(4, "Enter up to 4 digits only").default(""),
    paymentNotes: z.string().trim().default(""),
  })
  .superRefine((val, ctx) => {
    if (val.paymentStatus === "Paid") {
      if (!val.paymentMethod) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentMethod"],
          message: "Please select a payment method.",
        });
      }
      if (!val.paymentReference || val.paymentReference.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentReference"],
          message: "Please enter or generate a UKVI payment reference.",
        });
      }
    }
  });

export const applicationSchema = z.object({
  referenceNumber: z.string().trim().min(3, "Reference number is required"),
  workerId: z.string().min(1, "Select a worker"),
  workerName: z.string().min(1),
  workerEmail: z.string().email(),
  visaRoute: z.enum([
    "Global Business Mobility",
    "Seasonal Worker",
    "Scale-up Worker",
    "Health & Care Worker",
    "Graduate Route",
  ]),
  applicationType: z.enum([
    "New Entry Clearance",
    "Visa Extension",
    "Change of Employment",
    "Dependent Visa",
  ]),
  cosNumber: z.string().optional().default(""),
  priority: z.enum(["Standard", "Priority", "Super Priority"]),
  status: z.enum([
    "Draft",
    "Document Review",
    "CoS Assigned",
    "Submitted to UKVI",
    "Approved",
    "Rejected",
    "Withdrawn",
  ]),
  targetDate: z.string().min(4, "Target decision date is required"),
  submittedDate: z.string().optional().default(""),
  decisionDate: z.string().optional().default(""),
  assignedOfficer: z.string().trim().min(2, "Assigned officer is required"),
  reviewNotes: z.string().optional().default(""),
});

export const manualAlertSchema = z.object({
  recipientEmail: z.string().trim().email("Valid recipient email required"),
  ccEmail: z.string().trim().email("Valid CC email required").optional().or(z.literal("")),
  subject: z.string().trim().min(3, "Subject is required"),
  message: z.string().trim().min(10, "Message body must be at least 10 characters"),
  workerId: z.string().optional().default(""),
  workerName: z.string().optional().default("Team Notification"),
});

export const orgSettingsSchema = z.object({
  companyName: z.string().trim().min(2),
  legalEntity: z.string().trim().min(2),
  website: z.string().trim().optional().default(""),
  sponsorLicenceNumber: z.string().trim().min(3),
  authorisingOfficer: z.string().trim().optional().default(""),
  contactEmail: z.string().trim().email("Enter valid email").optional().or(z.literal("")).default(""),
  contactPhone: z.string().trim().optional().default(""),
  ukAddress: z.string().trim().optional().default(""),
  intlAddress: z.string().trim().optional().default(""),
  auditClearedBefore: z.string().trim().optional().default(""),
});

export const quotaSettingsSchema = z.object({
  definedQuotaTotal: z.coerce.number().int().min(0).max(5000),
  undefinedQuotaTotal: z.coerce.number().int().min(0).max(5000),
  allocationYear: z.string().trim().min(4),
  licenceExpiryDate: z.string().min(4),
});
