import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFirebaseIdToken } from "@/lib/firebase/auth-verify";
import {
  buildExpiryAlertHtml,
  getBrevoConfig,
  sendBrevoEmail,
} from "@/lib/brevo/server";

const reminderItemSchema = z.object({
  workerId: z.string().min(1),
  workerName: z.string().min(1),
  employeeCode: z.string().default(""),
  email: z.string().email(),
  visaType: z.string().default("Global Business Mobility"),
  visaNumber: z.string().default(""),
  cosNumber: z.string().default(""),
  visaExpiry: z.string().min(4),
  daysRemaining: z.number(),
  threshold: z.enum(["90d", "60d", "30d", "7d", "expired"]),
  branch: z.string().default("London HQ"),
  jobTitle: z.string().default("Sponsored Worker"),
  customNote: z.string().optional(),
});

const batchSchema = z.object({
  items: z.array(reminderItemSchema).min(1).max(100),
  ccEmail: z.string().email().optional().or(z.literal("")),
  senderName: z.string().optional(),
  senderEmail: z.string().email().optional().or(z.literal("")),
});

const THRESHOLD_LABELS: Record<string, string> = {
  "90d": "90-Day",
  "60d": "60-Day",
  "30d": "30-Day",
  "7d": "7-Day Critical",
  expired: "Expired Visa",
};

export async function POST(req: Request) {
  const user = await verifyFirebaseIdToken(req.headers.get("authorization"));
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = batchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid reminder batch" },
      { status: 400 }
    );
  }

  const cfg = getBrevoConfig();
  const { items, ccEmail, senderName, senderEmail } = parsed.data;
  const results = [];

  for (const item of items) {
    const thresholdLabel = THRESHOLD_LABELS[item.threshold] || item.threshold;
    const prefix =
      item.threshold === "7d" || item.threshold === "expired"
        ? "[URGENT]"
        : `[${thresholdLabel} Notice]`;
    const subject = `${prefix} Visa Expiry Alert: ${item.workerName} (${item.employeeCode || item.visaNumber})`;

    const htmlContent = buildExpiryAlertHtml({
      workerName: item.workerName,
      employeeCode: item.employeeCode,
      visaType: item.visaType,
      visaNumber: item.visaNumber,
      cosNumber: item.cosNumber,
      visaExpiry: item.visaExpiry,
      daysRemaining: item.daysRemaining,
      thresholdLabel,
      branch: item.branch,
      jobTitle: item.jobTitle,
      customNote: item.customNote,
    });

    const sendRes = await sendBrevoEmail({
      toEmail: item.email,
      toName: item.workerName,
      ccEmail: ccEmail || undefined,
      subject,
      htmlContent,
      senderName: senderName || cfg.senderName,
      senderEmail: senderEmail || cfg.senderEmail,
      tags: ["sponsorpro", "visa-expiry", item.threshold],
    });

    results.push({
      workerId: item.workerId,
      workerName: item.workerName,
      email: item.email,
      threshold: item.threshold,
      daysRemaining: item.daysRemaining,
      subject,
      ok: sendRes.ok,
      messageId: sendRes.messageId || "",
      error: sendRes.error || "",
    });
  }

  return NextResponse.json({
    ok: true,
    total: results.length,
    sentCount: results.filter((r) => r.ok).length,
    failedCount: results.filter((r) => !r.ok).length,
    results,
  });
}
