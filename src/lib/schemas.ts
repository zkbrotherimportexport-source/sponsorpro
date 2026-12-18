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
      .enum(["Pending", "Paid", "Failed", "Refunded"])
      .optional()
      .default("Pending"),
    feeTier: z
      .enum([
        "Worker / GBM (£525)",
        "Temporary / Seasonal (£55)",
        "Custom",
      ])
      .optional()
      .default("Custom"),
    sponsorSize: z
      .enum(["Small / Charitable", "Medium / Large"])
      .optional()
      .default("Small / Charitable"),
    iscDurationYears: z.coerce.number().int().min(1).max(5).optional().default(1),
    iscExempt: z.boolean().optional().default(false),
    priorityService: z.boolean().optional().default(false),
    cosFeeGbp: z.coerce.number().min(0).optional().default(0),
    iscFeeGbp: z.coerce.number().min(0).optional().default(0),
    priorityFeeGbp: z.coerce.number().min(0).optional().default(0),
    paymentAmountGbp: z.coerce.number().min(0).optional().default(0),
    amountPaidGbp: z.coerce.number().min(0).optional().default(0),
    outstandingBalanceGbp: z.coerce.number().min(0).optional().default(0),
    selectedFeeIds: z.array(z.string()).optional().default([]),
    feeLineItems: z
      .array(
        z.object({
          feeId: z.string(),
          name: z.string(),
          category: z.enum([
            "Base CoS Fee",
            "Per-Year Surcharge",
            "Optional Service",
            "Admin / Processing",
          ]),
          unitAmountGbp: z.coerce.number().min(0),
          quantity: z.coerce.number().int().min(1),
          totalGbp: z.coerce.number().min(0),
          perYear: z.boolean(),
          optional: z.boolean(),
        })
      )
      .optional()
      .default([]),
    paymentMethodId: z.string().trim().optional().default(""),
    paymentMethod: z.string().trim().optional().default(""),
    paymentReference: z.string().trim().optional().default(""),
    payerName: z.string().trim().optional().default(""),
    cardLast4: z.string().trim().max(4).optional().default(""),
    paymentNotes: z.string().trim().optional().default(""),
    proofUrl: z.string().trim().optional().default(""),
    proofFileName: z.string().trim().optional().default(""),
    proofPublicId: z.string().trim().optional().default(""),
    proofStatus: z
      .enum(["Not Submitted", "Pending Review", "Verified", "Rejected"])
      .optional()
      .default("Not Submitted"),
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
    paymentStatus: z.enum(["Pending", "Paid", "Failed", "Refunded"]),
    feeTier: z
      .enum([
        "Worker / GBM (£525)",
        "Temporary / Seasonal (£55)",
        "Custom",
      ])
      .default("Custom"),
    sponsorSize: z
      .enum(["Small / Charitable", "Medium / Large"])
      .default("Small / Charitable"),
    iscDurationYears: z.coerce.number().int().min(1).max(5).default(1),
    iscExempt: z.boolean().default(false),
    priorityService: z.boolean().default(false),
    cosFeeGbp: z.coerce.number().min(0, "Fee must be non-negative").default(0),
    iscFeeGbp: z.coerce.number().min(0, "Levy must be non-negative").default(0),
    priorityFeeGbp: z.coerce.number().min(0, "Optional service fee must be non-negative").default(0),
    paymentAmountGbp: z.coerce.number().min(0, "Total amount must be non-negative"),
    paymentMethodId: z.string().trim().optional().default(""),
    paymentMethod: z.string().trim().default(""),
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
          message: "Please enter or generate a payment reference.",
        });
      }
    }
  });

export const configurableFeeItemSchema = z.object({
  id: z.string().trim().min(1),
  code: z.string().trim().min(2, "Fee code is required").max(24),
  name: z.string().trim().min(2, "Fee name is required").max(80),
  description: z.string().trim().max(240).default(""),
  category: z.enum([
    "Base CoS Fee",
    "Per-Year Surcharge",
    "Optional Service",
    "Admin / Processing",
  ]),
  amountGbp: z.coerce.number().min(0, "Fee amount must be £0 or more"),
  appliesToCosType: z.enum(["All", "Defined", "Undefined"]),
  perYear: z.boolean(),
  optional: z.boolean(),
  active: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).default(1),
});

export const configurablePaymentMethodSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(2, "Method name is required").max(60),
  methodType: z.enum(["Bank Transfer", "Card Payment", "Portal / Account", "Other"]),
  instructions: z.string().trim().min(4, "Payment instructions are required").max(500),
  accountDetails: z.string().trim().max(240).default(""),
  referencePrefix: z.string().trim().min(2, "Prefix required").max(8),
  requiresProof: z.boolean(),
  active: z.boolean(),
});

export const cosPaymentSubmissionSchema = z.object({
  cosId: z.string().trim().min(1),
  cosNumber: z.string().trim().min(3),
  paymentMethodId: z.string().trim().min(1, "Select a payment method"),
  paymentMethodName: z.string().trim().min(1, "Select a payment method"),
  paymentReference: z.string().trim().min(3, "Enter a payment reference (min 3 chars)"),
  payerName: z.string().trim().min(2, "Enter payer / officer name"),
  cardLast4: z.string().trim().max(4).optional().default(""),
  proofUrl: z.string().trim().optional().default(""),
  proofFileName: z.string().trim().optional().default(""),
  submissionNote: z.string().trim().max(500).optional().default(""),
});

export const cosVerificationDecisionSchema = z
  .object({
    decision: z.enum(["Pending", "Paid", "Failed", "Refunded"]),
    verificationConfirmed: z.boolean(),
    verificationNote: z.string().trim().max(500).default(""),
    rejectionReason: z.string().trim().max(500).default(""),
  })
  .superRefine((val, ctx) => {
    if (val.decision === "Paid" && !val.verificationConfirmed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verificationConfirmed"],
        message: "Confirm payment verification before marking Paid.",
      });
    }
    if (val.decision === "Failed" && val.rejectionReason.trim().length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejectionReason"],
        message: "Provide a clear reason when rejecting proof or marking Failed.",
      });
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
