import { NextResponse } from "next/server";
import { getBrevoConfig } from "@/lib/brevo/server";

export async function GET() {
  const brevo = getBrevoConfig();
  return NextResponse.json({
    ok: true,
    service: "UK Visas & Immigration · Sponsorship Management System",
    firebaseConfigured: Boolean(
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
    ),
    firebaseProjectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || null,
    brevoConfigured: brevo.configured,
    brevoSenderConfigured: Boolean(brevo.senderEmail),
    cloudinaryEnvConfigured: Boolean(
      process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME &&
        (process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET ||
          process.env.CLOUDINARY_API_SECRET)
    ),
    cronServiceAccountConfigured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_KEY),
    timestamp: new Date().toISOString(),
  });
}
