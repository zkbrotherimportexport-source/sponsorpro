import { ZK_BRAND } from "@/lib/constants";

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

export function getBrevoConfig() {
  const apiKey = process.env.BREVO_API_KEY || "";
  const smtpKey = process.env.BREVO_SMTP_KEY || "";
  const senderName = process.env.BREVO_SENDER_NAME || "ZK Brothers SponsorPro";
  const senderEmail = process.env.BREVO_SENDER_EMAIL || ZK_BRAND.email;
  return {
    apiKey,
    smtpKey,
    senderName,
    senderEmail,
    configured: Boolean(apiKey),
  };
}

export async function testBrevoConnection(): Promise<{
  ok: boolean;
  email?: string;
  companyName?: string;
  plan?: string;
  error?: string;
}> {
  const { apiKey, senderEmail } = getBrevoConfig();
  if (!apiKey) {
    return { ok: false, error: "Email service key is not configured on the server." };
  }
  try {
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
        email: data.email || senderEmail,
        companyName: data.companyName || ZK_BRAND.companyName,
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
          email: senderEmail,
          companyName: ZK_BRAND.companyName,
          plan: `SMTP Scoped (${smtpData.delivered ?? 0} delivered)`,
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

  const body: Record<string, unknown> = {
    sender: {
      name: payload.senderName || cfg.senderName,
      email: payload.senderEmail || cfg.senderEmail,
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
                    <div style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">ZK BROTHERS · SponsorPro</div>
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
                Dear ${params.workerName} &amp; ZK Brothers Compliance Team,
              </p>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">
                Our automated SponsorPro monitoring system has triggered the <strong>${params.thresholdLabel}</strong> compliance milestone for the sponsorship record summarized below. Please verify right-to-work documents, CoS renewal requirements, and UKVI extension schedules promptly.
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
                <li>Confirm CoS extension allocation availability under ZK Brothers' annual quota.</li>
                <li>Submit extension or renewal review inside SponsorPro before the UKVI cutoff.</li>
              </ul>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:18px 28px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.5;">
              <strong>${ZK_BRAND.legalEntity}</strong> · ${ZK_BRAND.website}<br/>
              UK Office: ${ZK_BRAND.ukAddress}<br/>
              Phone / WhatsApp: ${ZK_BRAND.phone} · Email: ${ZK_BRAND.email}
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
              <div style="font-size:18px;font-weight:700;color:#ffffff;">ZK BROTHERS · SponsorPro</div>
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
              <p style="margin:0;font-size:13px;color:#64748b;">Sent by ${params.senderName} via ZK Brothers SponsorPro.</p>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:16px 28px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
              ${ZK_BRAND.legalEntity} · ${ZK_BRAND.website} · ${ZK_BRAND.phone}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
