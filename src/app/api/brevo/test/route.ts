import { NextResponse } from "next/server";
import { verifyFirebaseIdToken } from "@/lib/firebase/auth-verify";
import {
  buildGeneralAlertHtml,
  getBrevoConfig,
  getRecentBrevoEvents,
  sendBrevoEmail,
  testBrevoConnection,
} from "@/lib/brevo/server";

export async function POST(req: Request) {
  const user = await verifyFirebaseIdToken(req.headers.get("authorization"));
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const status = await testBrevoConnection();
  if (!status.ok) {
    return NextResponse.json(status, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const testEmail = typeof body?.testEmail === "string" ? body.testEmail.trim() : "";

  if (testEmail) {
    const cfg = getBrevoConfig();
    const sent = await sendBrevoEmail({
      toEmail: testEmail,
      toName: body?.senderName || "Compliance Team",
      senderName: body?.senderName || cfg.senderName,
      senderEmail: body?.senderEmail || cfg.senderEmail,
      subject: "UK Visas & Immigration · Email Integration Verified",
      htmlContent: buildGeneralAlertHtml({
        title: "Transactional Alert Test Successful",
        recipientName: "Compliance Officer",
        body: "This is a live verification email from UK Visas & Immigration. Automated 90, 60, 30, and 7-day visa expiry reminders and compliance alerts are active.",
        senderName: body?.senderName || cfg.senderName,
      }),
      tags: ["sponsorpro", "test"],
    });
    const recentEvents = await getRecentBrevoEvents(cfg.apiKey, testEmail);
    return NextResponse.json({
      ...status,
      testEmailSent: sent.ok,
      messageId: sent.messageId,
      testError: sent.error,
      recentEvents,
    });
  }

  return NextResponse.json(status);
}
