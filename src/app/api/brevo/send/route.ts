import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFirebaseIdToken } from "@/lib/firebase/auth-verify";
import {
  buildGeneralAlertHtml,
  getBrevoConfig,
  sendBrevoEmail,
} from "@/lib/brevo/server";

const sendPayloadSchema = z.object({
  toEmail: z.string().email(),
  toName: z.string().optional().default("Recipient"),
  ccEmail: z.string().email().optional().or(z.literal("")),
  subject: z.string().min(3),
  message: z.string().min(5),
  senderName: z.string().optional(),
  senderEmail: z.string().email().optional().or(z.literal("")),
  tags: z.array(z.string()).optional(),
});

export async function POST(req: Request) {
  const user = await verifyFirebaseIdToken(req.headers.get("authorization"));
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = sendPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid email payload" },
      { status: 400 }
    );
  }

  const cfg = getBrevoConfig();
  const data = parsed.data;
  const htmlContent = buildGeneralAlertHtml({
    title: data.subject,
    recipientName: data.toName,
    body: data.message,
    senderName: data.senderName || cfg.senderName,
  });

  const result = await sendBrevoEmail({
    toEmail: data.toEmail,
    toName: data.toName,
    ccEmail: data.ccEmail || undefined,
    subject: data.subject,
    htmlContent,
    textContent: data.message,
    senderName: data.senderName || cfg.senderName,
    senderEmail: data.senderEmail || cfg.senderEmail,
    tags: data.tags || ["sponsorpro", "manual"],
  });

  if (!result.ok) {
    return NextResponse.json(result, { status: 502 });
  }
  return NextResponse.json(result);
}
