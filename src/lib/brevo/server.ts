import { PORTAL_BRAND } from "@/lib/constants";

const BREVO_API_BASE = "https://api.brevo.com/v3";

export interface SendBrevoEmailPayload {
  toEmail: string;
  toName?: string;
  ccEmail?: string;
  subject: string;
  htmlContent: string;
  textContent?: string;
  senderName?: string;
  senderEmail?: string;
  tags?: string[];
}

export interface BrevoSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

export function isPlaceholderEmail(email?: string | null): boolean {
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return true;
  if (clean.endsWith("@example.com") || clean.endsWith("@example.org")) return true;
  if (clean.includes("your-verified-sender")) return true;
  return false;
}

let cachedSenders: { fetchedAt: number; emails: string[] } | null = null;

export async function getVerifiedBrevoSenders(apiKey: string): Promise<string[]> {
  if (!apiKey) return [];
  const now = Date.now();
  if (cachedSenders && now - cachedSenders.fetchedAt < 5 * 60 * 1000) {
    return cachedSenders.emails;
  }
  try {
    const res = await fetch(`${BREVO_API_BASE}/senders`, {
      method: "GET",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
      },
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    const list = Array.isArray(data?.senders) ? data.senders : [];
    const active = list
      .filter((s: { active?: boolean; email?: string }) => s?.active !== false && typeof s?.email === "string")
      .map((s: { email: string }) => s.email.trim())
      .filter(Boolean);
    cachedSenders = { fetchedAt: now, emails: active };
    return active;
  } catch {
    return [];
  }
}

export async function getRecentBrevoEvents(apiKey: string, recipientEmail?: string): Promise<unknown[]> {
  if (!apiKey) return [];
  try {
    const qs = new URLSearchParams({ limit: "5" });
    if (recipientEmail) qs.set("email", recipientEmail);
    const res = await fetch(`${BREVO_API_BASE}/smtp/statistics/events?${qs.toString()}`, {
      method: "GET",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
      },
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data?.events) ? data.events : [];
  } catch {
    return [];
  }
}

export function getBrevoConfig() {
  const apiKey = process.env.BREVO_API_KEY || "";
  const smtpKey = process.env.BREVO_SMTP_KEY || "";
  const senderName = process.env.BREVO_SENDER_NAME || PORTAL_BRAND.appName;
  const rawSenderEmail = process.env.BREVO_SENDER_EMAIL || PORTAL_BRAND.email;
  const senderEmail = isPlaceholderEmail(rawSenderEmail) ? "" : rawSenderEmail.trim();
  return {
    apiKey,
    smtpKey,
    senderName,
    senderEmail,
    rawSenderEmail,
    senderIsPlaceholder: isPlaceholderEmail(rawSenderEmail),
    configured: Boolean(apiKey),
  };
}

export async function testBrevoConnection(): Promise<{
  ok: boolean;
  email?: string;
  verifiedSenders?: string[];
  senderConfigured?: boolean;
  companyName?: string;
  plan?: string;
  error?: string;
}> {
  const { apiKey, senderEmail } = getBrevoConfig();
  if (!apiKey) {
    return { ok: false, error: "Email service key is not configured on the server." };
  }
  try {
    const verifiedSenders = await getVerifiedBrevoSenders(apiKey);
    const resolvedSender = senderEmail || verifiedSenders[0] || "";

    const res = await fetch(`${BREVO_API_BASE}/account`, {
      method: "GET",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
      },
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return {
        ok: true,
        email: resolvedSender || data.email || "",
        verifiedSenders,
        senderConfigured: Boolean(resolvedSender),
        companyName: data.companyName || PORTAL_BRAND.appName,
        plan: Array.isArray(data.plan) && data.plan[0] ? data.plan[0].type : "active",
      };
    }

    // Many Brevo keys are scoped strictly to Transactional SMTP and cannot read /v3/account.
    if (res.status === 403) {
      const smtpRes = await fetch(
        `${BREVO_API_BASE}/smtp/statistics/aggregatedReport`,
        {
          method: "GET",
          headers: {
            accept: "application/json",
            "api-key": apiKey,
          },
          cache: "no-store",
        }
      );
      const smtpData = await smtpRes.json().catch(() => ({}));
      if (smtpRes.ok) {
        return {
          ok: true,
          email: resolvedSender,
          verifiedSenders,
          senderConfigured: Boolean(resolvedSender),
          companyName: PORTAL_BRAND.appName,
          plan: `SMTP Scoped (${smtpData.delivered ?? 0} delivered, ${smtpData.hardBounces ?? 0} hard bounces, ${smtpData.blocked ?? 0} blocked)`,
        };
      }
    }

    return {
      ok: false,
      error: data?.message || `Email service error (${res.status})`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to connect to email alert service",
    };
  }
}

export async function sendBrevoEmail(
  payload: SendBrevoEmailPayload
): Promise<BrevoSendResult> {
  const cfg = getBrevoConfig();
  if (!cfg.apiKey) {
    return {
      ok: false,
      error: "BREVO_API_KEY is missing in server environment.",
    };
  }

  let effectiveSenderEmail = !isPlaceholderEmail(payload.senderEmail)
    ? payload.senderEmail!.trim()
    : cfg.senderEmail;

  if (!effectiveSenderEmail) {
    const verifiedSenders = await getVerifiedBrevoSenders(cfg.apiKey);
    effectiveSenderEmail = verifiedSenders[0] || "";
  }

  if (!effectiveSenderEmail) {
    return {
      ok: false,
      error:
        "No verified sender email is configured (BREVO_SENDER_EMAIL is set to a placeholder). Configure your verified Brevo sender in Settings -> System Config or BREVO_SENDER_EMAIL.",
    };
  }

  const body: Record<string, unknown> = {
    sender: {
      name: payload.senderName || cfg.senderName,
      email: effectiveSenderEmail,
    },
    to: [
      {
        email: payload.toEmail,
        name: payload.toName || payload.toEmail,
      },
    ],
    subject: payload.subject,
    htmlContent: payload.htmlContent,
  };

  if (payload.ccEmail && payload.ccEmail !== payload.toEmail) {
    body.cc = [{ email: payload.ccEmail }];
  }
  if (payload.textContent) {
    body.textContent = payload.textContent;
  }
  if (payload.tags && payload.tags.length > 0) {
    body.tags = payload.tags;
  }

  try {
    const res = await fetch(`${BREVO_API_BASE}/smtp/email`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "api-key": cfg.apiKey,
      },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: data?.message || `Brevo SMTP API returned ${res.status}`,
      };
    }
    return {
      ok: true,
      messageId: data.messageId || `brevo-${Date.now()}`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Brevo network failure",
    };
  }
}

export function buildExpiryAlertHtml(params: {
  workerName: string;
  employeeCode: string;
  visaType: string;
  visaNumber: string;
  cosNumber: string;
  visaExpiry: string;
  daysRemaining: number;
  thresholdLabel: string;
  branch: string;
  jobTitle: string;
  customNote?: string;
}): string {
  const isCritical = params.daysRemaining <= 7;
  const isHigh = params.daysRemaining > 7 && params.daysRemaining <= 30;
  const badgeColor = isCritical
    ? "#dc2626"
    : isHigh
      ? "#d97706"
      : "#1a365d";
  const badgeBg = isCritical
    ? "#fef2f2"
    : isHigh
      ? "#fffbeb"
      : "#eff6ff";
  const countdownText =
    params.daysRemaining < 0
      ? `EXPIRED ${Math.abs(params.daysRemaining)} DAYS AGO`
      : params.daysRemaining === 0
        ? "EXPIRES TODAY"
        : `EXPIRES IN ${params.daysRemaining} DAYS`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#f4f6f9;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:#1a365d;padding:24px 28px;border-bottom:4px solid #d4af37;">
              <table width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">${PORTAL_BRAND.appName}</div>
                    <div style="font-size:12px;color:#e2e8f0;margin-top:4px;">UKVI Sponsor Compliance & Visa Expiry Automated Notice</div>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:700;border:1px solid ${badgeColor};">
                      ${params.thresholdLabel.toUpperCase()} ALERT
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <div style="padding:14px 16px;border-radius:8px;background:${badgeBg};border-left:4px solid ${badgeColor};margin-bottom:22px;">
                <div style="font-size:12px;font-weight:700;color:${badgeColor};letter-spacing:0.5px;">${countdownText}</div>
                <div style="font-size:15px;font-weight:600;color:#0f172a;margin-top:4px;">
                  Sponsored Visa Compliance Action Required for ${params.workerName}
                </div>
              </div>

              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
                Dear ${params.workerName} &amp; Compliance Team,
              </p>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">
                Our automated ${PORTAL_BRAND.appName} monitoring system has triggered the <strong>${params.thresholdLabel}</strong> compliance milestone for the sponsorship record summarized below. Please verify right-to-work documents, CoS renewal requirements, and UKVI extension schedules promptly.
              </p>

              <table width="100%" cellspacing="0" cellpadding="8" style="border-collapse:collapse;margin-bottom:22px;font-size:13px;border:1px solid #e2e8f0;border-radius:8px;">
                <tr style="background:#f8fafc;">
                  <td style="border-bottom:1px solid #e2e8f0;color:#64748b;width:40%;">Worker / Code</td>
                  <td style="border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${params.workerName} (${params.employeeCode})</td>
                </tr>
                <tr>
                  <td style="border-bottom:1px solid #e2e8f0;color:#64748b;">Role &amp; Branch</td>
                  <td style="border-bottom:1px solid #e2e8f0;font-weight:500;color:#0f172a;">${params.jobTitle} · ${params.branch}</td>
                </tr>
                <tr style="background:#f8fafc;">
                  <td style="border-bottom:1px solid #e2e8f0;color:#64748b;">Visa Route &amp; Ref</td>
                  <td style="border-bottom:1px solid #e2e8f0;font-weight:500;color:#0f172a;">${params.visaType} (${params.visaNumber})</td>
                </tr>
                <tr>
                  <td style="border-bottom:1px solid #e2e8f0;color:#64748b;">Assigned CoS</td>
                  <td style="border-bottom:1px solid #e2e8f0;font-weight:500;color:#0f172a;">${params.cosNumber || "Not Linked"}</td>
                </tr>
                <tr style="background:#f8fafc;">
                  <td style="color:#64748b;">Visa Expiry Date</td>
                  <td style="font-weight:700;color:${badgeColor};">${params.visaExpiry}</td>
                </tr>
              </table>

              ${
                params.customNote
                  ? `<div style="padding:12px 14px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;font-size:13px;color:#334155;margin-bottom:20px;"><strong>Compliance Note:</strong> ${params.customNote}</div>`
                  : ""
              }

              <div style="font-size:13px;line-height:1.6;color:#475569;margin-bottom:8px;">
                <strong>Recommended Next Steps:</strong>
              </div>
              <ul style="margin:0 0 22px;padding-left:18px;font-size:13px;line-height:1.7;color:#475569;">
                <li>Verify valid passport (&ge; 6 months remaining) and updated Right to Work share code.</li>
                <li>Confirm CoS extension allocation availability under the annual sponsor quota.</li>
                <li>Submit extension or renewal review inside the ${PORTAL_BRAND.tagline} before the UKVI cutoff.</li>
              </ul>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:18px 28px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.5;">
              <strong>${PORTAL_BRAND.appName}</strong> · ${PORTAL_BRAND.tagline}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildGeneralAlertHtml(params: {
  title: string;
  recipientName: string;
  body: string;
  senderName: string;
}): string {
  const safeBody = params.body.replace(/\n/g, "<br/>");
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;background-color:#f4f6f9;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:#1a365d;padding:22px 28px;border-bottom:4px solid #d4af37;">
              <div style="font-size:18px;font-weight:700;color:#ffffff;">${PORTAL_BRAND.appName}</div>
              <div style="font-size:12px;color:#e2e8f0;margin-top:4px;">Compliance &amp; Workforce Notification</div>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;">
              <h2 style="margin:0 0 14px;font-size:17px;color:#0f172a;">${params.title}</h2>
              <p style="margin:0 0 14px;font-size:14px;color:#334155;">Hello ${params.recipientName},</p>
              <div style="font-size:14px;line-height:1.65;color:#334155;padding:16px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;margin-bottom:20px;">
                ${safeBody}
              </div>
              <p style="margin:0;font-size:13px;color:#64748b;">Sent by ${params.senderName} via ${PORTAL_BRAND.appName}.</p>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:16px 28px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
              ${PORTAL_BRAND.appName} · ${PORTAL_BRAND.tagline}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
