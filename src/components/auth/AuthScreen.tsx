"use client";

import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { ZK_BRAND } from "@/lib/constants";

function resolveSignInIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (!trimmed.includes("@")) {
    return `${trimmed}@zkbrothers.uk`;
  }
  const [, domain = ""] = trimmed.split("@");
  if (!domain.includes(".")) {
    return `${trimmed}.uk`;
  }
  return trimmed;
}

export function AuthScreen() {
  const { signIn } = useAuth();
  const [userId, setUserId] = useState("Info@zkbrothers");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const trimmedId = userId.trim();
  const resolvedEmail = resolveSignInIdentifier(trimmedId);
  const usesAlias = Boolean(trimmedId) && resolvedEmail.toLowerCase() !== trimmedId.toLowerCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    if (!trimmedId || !password) {
      setError("Please enter both your User ID and password.");
      return;
    }

    setBusy(true);
    try {
      await signIn(resolvedEmail, password);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : "Sign in failed";
      if (raw.includes("auth/invalid-credential") || raw.includes("auth/invalid-email")) {
        setError(
          "Invalid User ID or password. Verify your credentials or enter your full work email."
        );
      } else if (raw.includes("auth/user-disabled")) {
        setError("This account has been disabled. Contact your administrator.");
      } else if (raw.includes("auth/too-many-requests")) {
        setError("Too many failed attempts. Please wait before trying again.");
      } else if (raw.includes("auth/operation-not-allowed")) {
        setError("Sign-in method is currently unavailable. Contact your administrator.");
      } else {
        setError("Unable to sign in. Please verify your credentials.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    setUserId("Info@zkbrothers");
    setPassword("");
    setError(null);
    setInfoNotice(null);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-white text-slate-900">
      {/* Top Brand Header */}
      <header className="w-full bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="h-9 w-1 shrink-0 bg-[#12325f]" aria-hidden="true" />
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-0.5">
              <img
                src={ZK_BRAND.logoPath}
                alt="ZK Brothers"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <div className="text-lg font-semibold leading-tight tracking-tight text-slate-900 sm:text-xl">
                {ZK_BRAND.companyName} &middot; {ZK_BRAND.appName}
              </div>
              <div className="text-[11px] text-slate-500">
                {ZK_BRAND.tagline}
              </div>
            </div>
          </div>
          <a
            href={ZK_BRAND.website}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-slate-600 hover:text-[#12325f] hover:underline"
          >
            {ZK_BRAND.website}
          </a>
        </div>

        {/* Classic Navy Breadcrumb Strip with Gold Trim */}
        <div className="border-t-2 border-[#d4af37] bg-[#12325f] text-white">
          <div className="mx-auto max-w-6xl px-4 py-1.5 text-xs sm:px-6">
            You are here &gt; SponsorPro management system &gt; Portal log in
          </div>
        </div>
      </header>

      {/* Main 3-Column Portal Layout */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-5 px-4 py-4 sm:px-6 sm:py-5 md:grid-cols-12 lg:gap-7">
        {/* Left Navigation Column */}
        <nav
          aria-label="Portal links"
          className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs md:col-span-2 md:flex-col md:space-y-2 md:gap-0"
        >
          <button
            type="button"
            onClick={() =>
              setInfoNotice(
                `${ZK_BRAND.legalEntity} (${ZK_BRAND.website}) — Visa, CoS Allocation & Workforce Compliance Suite.`
              )
            }
            className="flex items-center gap-1.5 text-left text-slate-700 hover:text-[#12325f] hover:underline"
          >
            <span className="font-bold text-[#3b6ca8]">&#8600;</span>
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setInfoNotice(null);
              document.getElementById("portal-user-id")?.focus();
            }}
            className="flex items-center gap-1.5 text-left font-semibold text-[#12325f] hover:underline"
          >
            <span className="font-bold text-[#3b6ca8]">&#8600;</span>
            <span>Log in</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setInfoNotice(
                `Contact ZK Brothers Support: ${ZK_BRAND.email} · ${ZK_BRAND.phone}`
              )
            }
            className="flex items-center gap-1.5 text-left text-slate-700 hover:text-[#12325f] hover:underline"
          >
            <span className="font-bold text-[#3b6ca8]">&#8600;</span>
            <span>Contact</span>
          </button>
        </nav>

        {/* Center Guidance + Login Table */}
        <main className="space-y-2.5 md:col-span-7 text-[11.5px] leading-snug text-slate-800 sm:text-xs">
          <h1 className="text-sm font-bold text-slate-900 sm:text-base">
            SponsorPro log in
          </h1>

          <p>
            You must hold an authorised ZK Brothers compliance account to log into
            SponsorPro.
          </p>

          <p>
            If you do not have an active account or need role permissions updated,
            please contact your{" "}
            <button
              type="button"
              onClick={() =>
                setInfoNotice(
                  `Accounts are provisioned by the SponsorPro Administrator (${ZK_BRAND.email}).`
                )
              }
              className="text-[#12325f] underline hover:text-[#0d2446]"
            >
              SponsorPro Administrator
            </button>
            .
          </p>

          <p>
            To log into SponsorPro, enter your User ID and password. You{" "}
            <strong>MUST</strong> be an appointed Admin, Manager, or Staff member to
            access worker records, Certificates of Sponsorship, and alert logs. Misuse
            of account credentials is audited automatically.
          </p>

          <p>
            If you are copying and pasting your User ID and/or password, please ensure
            trailing spaces are not included at the end. Repeated failed sign-in attempts
            may temporarily lock access for security protection.
          </p>

          <p>
            You must have JavaScript enabled in your browser to use real-time sync,
            document previews, and report downloads in SponsorPro.
          </p>

          <p className="font-bold text-slate-900">
            You must never share your SponsorPro User ID and/or password with another
            person. Keep login details strictly confidential.
          </p>

          {/* Compact Two-Tone Login Box */}
          <form onSubmit={handleSubmit} className="max-w-md space-y-2 pt-0.5">
            {error && (
              <div
                role="alert"
                className="border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800"
              >
                {error}
              </div>
            )}

            {infoNotice && (
              <div className="border border-[#c9dced] bg-[#eef5fb] px-3 py-1.5 text-xs text-[#12325f]">
                {infoNotice}
              </div>
            )}

            <div className="border border-slate-300 bg-[#eceeef]">
              <div className="border-b border-slate-300 bg-[#d8dbe0] px-3 py-1 text-xs font-bold text-slate-900">
                Portal log in
              </div>
              <div className="space-y-2 px-3 py-2.5">
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-12 sm:items-start">
                  <label
                    htmlFor="portal-user-id"
                    className="pt-1 text-xs text-slate-800 sm:col-span-4"
                  >
                    User ID:
                  </label>
                  <div className="sm:col-span-8">
                    <input
                      id="portal-user-id"
                      type="text"
                      required
                      autoComplete="username"
                      value={userId}
                      onChange={(e) => setUserId(e.target.value)}
                      placeholder="Info@zkbrothers or name@zkbrothers.uk"
                      className="w-full border border-slate-700 bg-white px-2 py-1 text-xs text-slate-900 focus:ring-1 focus:ring-[#12325f] focus:outline-none"
                    />
                    {usesAlias && (
                      <div className="mt-0.5 text-[11px] text-slate-600">
                        Shorthand maps to{" "}
                        <span className="font-mono text-slate-800">
                          {resolvedEmail.toLowerCase()}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-1 sm:grid-cols-12 sm:items-center">
                  <label
                    htmlFor="portal-password"
                    className="text-xs text-slate-800 sm:col-span-4"
                  >
                    Password:
                  </label>
                  <div className="flex items-center gap-1.5 sm:col-span-8">
                    <input
                      id="portal-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full border border-slate-400 bg-white px-2 py-1 text-xs text-slate-900 focus:border-slate-700 focus:ring-1 focus:ring-[#12325f] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="shrink-0 border border-slate-400 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-1">
              <button
                type="submit"
                disabled={busy}
                className="bg-[#12325f] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0d2446] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? "Logging in..." : "Log in"}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={busy}
                className="bg-[#12325f] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0d2446] disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </form>
        </main>

        {/* Right SEE ALSO Sidebar */}
        <aside className="text-xs md:col-span-3">
          <div className="border border-[#c9dced] bg-[#eef5fb]">
            <div className="flex items-center justify-between bg-[#d5e5f2] px-3 py-1.5 font-bold text-slate-900">
              <span>SEE ALSO</span>
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-xs bg-[#12325f] text-[11px] font-bold text-white">
                i
              </span>
            </div>
            <ul className="divide-y divide-[#dce8f3] text-[#12325f]">
              <li>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      "SponsorPro includes Worker Directory, CoS Quotas, Visa Applications, Document Vault, Reports (PDF/Excel), and automated 90/60/30/7-day expiry alerts."
                    )
                  }
                  className="flex w-full items-start gap-1.5 px-3 py-2 text-left hover:bg-[#e3eff9]"
                >
                  <span className="text-[#3b6ca8]">&gt;</span>
                  <span>SponsorPro Guidance &amp; User Guides</span>
                </button>
              </li>
              <li>
                <a
                  href={ZK_BRAND.website}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-start gap-1.5 px-3 py-2 text-left hover:bg-[#e3eff9]"
                >
                  <span className="text-[#3b6ca8]">&gt;</span>
                  <span>Information for ZK Brothers Sponsors</span>
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      "Role-based access controls enforce Admin, Manager, and Staff permissions and record an immutable audit trail."
                    )
                  }
                  className="flex w-full items-start gap-1.5 px-3 py-2 text-left hover:bg-[#e3eff9]"
                >
                  <span className="text-[#3b6ca8]">&gt;</span>
                  <span>Security &amp; Access Policy</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      `Account & password reset support: contact ${ZK_BRAND.email} or ${ZK_BRAND.phone}.`
                    )
                  }
                  className="flex w-full items-start gap-1.5 px-3 py-2 text-left hover:bg-[#e3eff9]"
                >
                  <span className="text-[#3b6ca8]">&gt;</span>
                  <span>Account Support &amp; Helpdesk</span>
                </button>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
