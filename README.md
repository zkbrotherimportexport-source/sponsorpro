# SponsorPro — ZK Brothers Visa & Worker Management System

Production-ready **Visa, Certificate of Sponsorship (CoS), Document Vault & Automated Expiry Compliance Platform** built with **Next.js (App Router + TypeScript + Tailwind CSS)**, **Firebase Auth & Real-time Firestore**, **Cloudinary**, and **Brevo** for **[ZK Brothers](https://zkbrothers.uk)**.

## Modules Included

1. **Dashboard (`/`)**: Executive compliance KPIs, 90/60/30/7-day visa expiry timeline with 1-click Brevo reminder dispatch, Defined/Undefined CoS quota meters, UKVI application pipeline, document vault status, and live audit stream.
2. **Workers (`/workers`)**: Searchable, filterable, sortable, paginated worker directory with mobile cards, full worker profile modal, and **Cloudinary Document Vault** (Passports, Visas/BRPs, CoS, Employment Contracts, Right-to-Work checks).
3. **Worker CoS (`/cos`)**: Defined & Undefined CoS allocation, annual quota configuration, 3-month CoS expiration tracking, and atomic worker linking.
4. **Applications (`/applications`)**: Full UKVI visa application pipeline (`Draft` → `Document Review` → `CoS Assigned` → `Submitted to UKVI` → `Approved` / `Rejected`), 6-point compliance checklist, RBAC approvals, and optional Brevo worker notifications.
5. **Reports (`/reports`)**: 5 compliance reports with filterable previews and one-click branded **PDF** (`jsPDF` + `jspdf-autotable`) and multi-sheet **Excel (.xlsx)** (`ExcelJS`) exports.
6. **Alerts / Messages (`/alerts`)**: Automated deduplicated **90, 60, 30, and 7-day** expiry alert engine + manual compliance message composer backed by Brevo's v3 Transactional Email API.
7. **Settings (`/settings`)**: Organization profile (`ZK Brothers Import Export Ltd`), Team & RBAC management (`Admin`, `Manager`, `Staff`), Firebase/Cloudinary/Brevo integration configuration & live health test, and immutable Audit Logs.

---

## Setup & Deployment Guide

### 1. Environment Variables
Copy `.env.example` to `.env.local` (already pre-configured for local development with your Firebase & Brevo keys; fill in your Cloudinary details or configure them inside **Settings → Integrations**):

```bash
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=sponsorpro-eba73
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=your-cloud-name
NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=your-unsigned-preset
BREVO_API_KEY=your-server-only-brevo-key
```

### 2. Firebase Console Configuration (`sponsorpro-eba73`)
1. **Authentication**: In Firebase Console → Authentication → Sign-in method, enable **Email/Password**.
2. **Firestore Database & Security Rules**:
   - Ensure Firestore is created in project `sponsorpro-eba73`.
   - Replace the default `allow read, write: if false;` rule with the RBAC rules in [`firestore.rules`](./firestore.rules) (via Firebase Console → Firestore → Rules, or `firebase deploy --only firestore:rules`).
3. **Admin-Provisioned Users**:
   - Self-registration is disabled on the sign-in screen. Create user accounts directly in **Firebase Console → Authentication → Users → Add user**.
   - The first Firebase Console user to sign in automatically claims Admin via `metadata/bootstrap`. Subsequent users initialize as `Staff` until promoted under **Settings → Users & RBAC**.
   - Click **Load ZK Brothers Sample Data** on the Dashboard (or Settings → Integrations) if you want starter records immediately.

### 3. Cloudinary Document Storage
- In Cloudinary Console → **Settings → Upload → Upload presets**, create an **Unsigned** upload preset (or configure `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` in `.env.local` for signed uploads).
- Enter your **Cloud Name** and **Upload Preset** under **Settings → Integrations**.

### 4. Brevo Email Reminders & Daily Cron
- Ensure `zkbrotherimportexport@gmail.com` (or your domain sender) is verified under **Brevo → Senders, Domains & Dedicated IPs**.
- Manual and batch **90/60/30/7-day** checks run directly from **Alerts / Messages** via `/api/brevo/reminders` (protected by Firebase ID token verification via `jose`).
- For unattended daily cron runs on Vercel (`vercel.json` runs `/api/cron/visa-reminders` daily at 08:00 UTC), set `CRON_SECRET` and `FIREBASE_SERVICE_ACCOUNT_KEY` in Vercel Environment Variables.

### 5. Local Commands
```bash
npm install
npm run dev
npm run build
npm run start
```
"# sponsorpro" 
"# sponsorpro" 
"# sponsorpro" 
