import { NextResponse } from "next/server";
import { SignJWT, importPKCS8 } from "jose";
import {
  buildExpiryAlertHtml,
  getBrevoConfig,
  sendBrevoEmail,
} from "@/lib/brevo/server";
import { getDaysUntilExpiry, getReminderMilestone } from "@/lib/utils";
import { PORTAL_BRAND } from "@/lib/constants";

async function getGoogleAccessToken(serviceAccountJson: string): Promise<{
  token: string;
  projectId: string;
}> {
  const sa = JSON.parse(serviceAccountJson) as {
    client_email: string;
    private_key: string;
    project_id: string;
  };
  const pk = await importPKCS8(sa.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({
    scope: "https://www.googleapis.com/auth/datastore",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(pk);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error("Failed to obtain Google OAuth2 token from service account");
  }
  return { token: tokenData.access_token, projectId: sa.project_id };
}

function fromFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return val.booleanValue;
  if ("mapValue" in val) {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (cronSecret && auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const brevoCfg = getBrevoConfig();
  if (!brevoCfg.configured) {
    return NextResponse.json(
      { ok: false, error: "BREVO_API_KEY is not configured" },
      { status: 500 }
    );
  }

  const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!saRaw) {
    return NextResponse.json({
      ok: true,
      mode: "manual-only",
      message:
        "Unattended cron requires FIREBASE_SERVICE_ACCOUNT_KEY in environment variables. In-app automated checks via Alerts -> Run Expiry Check work immediately without a service account.",
    });
  }

  try {
    const { token, projectId } = await getGoogleAccessToken(saRaw);
    const listUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/workers?pageSize=300`;
    const workersRes = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const workersJson = await workersRes.json();
    const docs = (workersJson.documents || []) as Array<{
      name: string;
      fields?: Record<string, Record<string, unknown>>;
    }>;

    let dispatched = 0;
    const processed: Array<{ worker: string; milestone: string; sent: boolean }> = [];

    for (const docItem of docs) {
      const f = docItem.fields || {};
      const fullName = String(fromFirestoreValue(f.fullName) || "");
      const email = String(fromFirestoreValue(f.email) || "");
      const visaExpiry = String(fromFirestoreValue(f.visaExpiry) || "");
      const employeeCode = String(fromFirestoreValue(f.employeeCode) || "");
      const visaType = String(fromFirestoreValue(f.visaType) || "Global Business Mobility");
      const visaNumber = String(fromFirestoreValue(f.visaNumber) || "");
      const cosNumber = String(fromFirestoreValue(f.cosNumber) || "");
      const branch = String(fromFirestoreValue(f.branch) || "");
      const jobTitle = String(fromFirestoreValue(f.jobTitle) || "");
      const remindersSent =
        (fromFirestoreValue(f.remindersSent) as Record<string, string>) || {};

      if (!email || !visaExpiry) continue;
      const days = getDaysUntilExpiry(visaExpiry);
      const milestone = getReminderMilestone(days);
      if (!milestone || remindersSent[milestone]) continue;

      const labelMap: Record<string, string> = {
        "90d": "90-Day",
        "60d": "60-Day",
        "30d": "30-Day",
        "7d": "7-Day Critical",
        expired: "Expired Visa",
      };
      const thresholdLabel = labelMap[milestone];
      const subject = `[${thresholdLabel}] Visa Expiry Alert: ${fullName} (${employeeCode})`;

      const sent = await sendBrevoEmail({
        toEmail: email,
        toName: fullName,
        ccEmail: PORTAL_BRAND.email || undefined,
        subject,
        htmlContent: buildExpiryAlertHtml({
          workerName: fullName,
          employeeCode,
          visaType,
          visaNumber,
          cosNumber,
          visaExpiry,
          daysRemaining: days ?? 0,
          thresholdLabel,
          branch,
          jobTitle,
        }),
        tags: ["sponsorpro", "cron", milestone],
      });

      if (sent.ok) {
        dispatched++;
        const docId = docItem.name.split("/").pop();
        const updatedMap = { ...remindersSent, [milestone]: new Date().toISOString() };
        const mapFields: Record<string, { stringValue: string }> = {};
        for (const [k, v] of Object.entries(updatedMap)) {
          mapFields[k] = { stringValue: v };
        }
        await fetch(
          `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/workers/${docId}?updateMask.fieldPaths=remindersSent`,
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              fields: { remindersSent: { mapValue: { fields: mapFields } } },
            }),
          }
        );
      }

      processed.push({ worker: fullName, milestone, sent: sent.ok });
    }

    return NextResponse.json({ ok: true, dispatched, processed });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Cron check failed" },
      { status: 500 }
    );
  }
}
