import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { verifyFirebaseIdToken } from "@/lib/firebase/auth-verify";

export async function POST(req: Request) {
  const user = await verifyFirebaseIdToken(req.headers.get("authorization"));
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!apiKey || !apiSecret) {
    return NextResponse.json({ signedAvailable: false });
  }

  const body = await req.json().catch(() => ({}));
  const folder =
    typeof body?.folder === "string" && body.folder.trim()
      ? body.folder.trim()
      : "zkbrothers/sponsorpro-documents";
  const timestamp = Math.floor(Date.now() / 1000);

  const toSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = createHash("sha1").update(toSign).digest("hex");

  return NextResponse.json({
    signedAvailable: true,
    signature,
    apiKey,
    timestamp,
    folder,
  });
}
