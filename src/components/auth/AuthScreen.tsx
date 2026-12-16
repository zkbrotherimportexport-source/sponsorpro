"use client";

import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { PORTAL_BRAND } from "@/lib/constants";

function resolveSignInCandidates(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.includes("@")) {
    const [, domain = ""] = trimmed.split("@");
    if (!domain.includes(".")) {
      const lower = trimmed.toLowerCase();
      return [`${lower}.uk`, `${lower}.com`];
    }
  }
  return [trimmed];
}

function SkyNavArrowIcon() {
  return (
    <svg
      viewBox="0 0 12 12"
      className="h-2.5 w-2.5 shrink-0 sm:h-3 sm:w-3"
      aria-hidden="true"
    >
      <path
        d="M2.2 3.3 L3.4 2.1 L7.5 6.2 L9.2 4.5 L9.4 9.4 L4.5 9.2 L6.2 7.5 Z"
        fill="#6dbde6"
      />
    </svg>
  );
}

function SeeAlsoInfoIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="h-3.5 w-3.5 shrink-0 sm:h-[18px] sm:w-[18px]"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="see-also-bg" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#6252b2" />
          <stop offset="50%" stopColor="#2c67c2" />
          <stop offset="100%" stopColor="#103f8a" />
        </linearGradient>
      </defs>
      <rect
        x="0.75"
        y="0.75"
        width="18.5"
        height="18.5"
        rx="3"
        fill="url(#see-also-bg)"
        stroke="#4f3590"
        strokeWidth="1.2"
      />
      <rect
        x="2.2"
        y="2.2"
        width="15.6"
        height="15.6"
        rx="2"
        fill="none"
        stroke="#9ee2ff"
        strokeWidth="1"
        strokeOpacity="0.85"
      />
      <rect
        x="4.2"
        y="4.5"
        width="6.4"
        height="10.5"
        rx="0.9"
        fill="none"
        stroke="#bae6fd"
        strokeWidth="1.15"
      />
      <path d="M5.8 7.6 H9 M5.8 11.4 H9" stroke="#bae6fd" strokeWidth="1.15" />
      <rect x="13.2" y="4.5" width="2.2" height="7.4" rx="0.8" fill="#bae6fd" />
      <rect x="13.2" y="13.1" width="2.2" height="2" rx="0.8" fill="#bae6fd" />
    </svg>
  );
}

function getAuthErrorSignature(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err && typeof err.code === "string"
      ? err.code
      : "";
  const message = err instanceof Error ? err.message : "";
  return `${code} ${message}`.trim();
}

export function AuthScreen() {
  const { signIn } = useAuth();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const trimmedId = userId.trim();
  const candidates = resolveSignInCandidates(trimmedId);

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
      let lastErr: unknown = null;
      for (let i = 0; i < candidates.length; i++) {
        try {
          await signIn(candidates[i], password);
          return;
        } catch (err: unknown) {
          lastErr = err;
          const sig = getAuthErrorSignature(err);
          const canRetryAlias =
            i < candidates.length - 1 &&
            (sig.includes("auth/invalid-credential") ||
              sig.includes("auth/user-not-found") ||
              sig.includes("auth/wrong-password") ||
              sig.includes("auth/too-many-requests"));
          if (!canRetryAlias) throw err;
        }
      }
      if (lastErr) throw lastErr;
    } catch (err: unknown) {
      const sig = getAuthErrorSignature(err);
      if (
        sig.includes("auth/invalid-credential") ||
        sig.includes("auth/invalid-email") ||
        sig.includes("auth/user-not-found") ||
        sig.includes("auth/wrong-password")
      ) {
        setError(
          "Invalid User ID or password. Enter your registered account email and password."
        );
      } else if (sig.includes("auth/user-disabled")) {
        setError("This account has been disabled. Contact your administrator.");
      } else if (sig.includes("auth/too-many-requests")) {
        setError("Too many failed attempts. Please wait a few minutes before trying again.");
      } else if (sig.includes("auth/operation-not-allowed")) {
        setError("Sign-in method is currently unavailable. Contact your administrator.");
      } else if (sig.includes("auth/not-configured")) {
        setError(
          "Sign-in service is not configured yet. Configure the required portal environment variables or contact your administrator."
        );
      } else {
        setError("Unable to sign in. Please verify your credentials.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    setUserId("");
    setPassword("");
    setError(null);
    setInfoNotice(null);
  };

  return (
    <div className="flex min-h-dvh flex-col overflow-x-hidden bg-white text-slate-900">
      {/* Top Brand Header */}
      <header className="w-full bg-white">
        <div className="mx-auto flex max-w-6xl items-center px-2.5 py-2 sm:px-6 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <img
              src={PORTAL_BRAND.logoPath}
              alt="UK Visas & Immigration"
              className="h-9 w-9 shrink-0 object-contain sm:h-12 sm:w-12"
            />
            <div className="min-w-0">
              <div className="truncate text-base font-normal leading-tight tracking-tight text-slate-900 sm:text-[26px]">
                UK Visas &amp; Immigration
              </div>
            </div>
          </div>
        </div>

        {/* Classic Stepped Blue Architectural Header & Breadcrumb Strip */}
        <div className="mx-auto w-full max-w-6xl px-2 sm:px-6">
          {/* Upper stepped double blue line */}
          <svg
            viewBox="0 0 1000 13"
            preserveAspectRatio="none"
            className="block h-[11px] w-full sm:h-[13px]"
            aria-hidden="true"
          >
            <path
              d="M0,3 H342 L352,7 H974 L986,1 H1000 V3.5 H987 L975,9.5 H351 L341,5.5 H0 Z"
              fill="#12325f"
            />
            <path
              d="M0,7.5 H340 L350,11 H975 L987,5 H1000 V13 H0 Z"
              fill="#12325f"
            />
          </svg>

          {/* Main Navy Breadcrumb Band */}
          <div className="bg-[#12325f] px-2.5 py-1 text-[10px] text-white sm:px-4 sm:py-1.5 sm:text-xs">
            You are here &gt; Sponsorship management system &gt; Portal log in
          </div>

          {/* Lower stepped left ledge */}
          <svg
            viewBox="0 0 1000 7"
            preserveAspectRatio="none"
            className="block h-[5px] w-full sm:h-[7px]"
            aria-hidden="true"
          >
            <path d="M0,0 H704 L692,7 H0 Z" fill="#12325f" />
          </svg>
        </div>
      </header>

      {/* Main 3-Column Portal Layout (Desktop Structure Preserved on Mobile) */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-12 items-start gap-2 px-2 py-3 sm:gap-5 sm:px-6 sm:py-5 lg:gap-7">
        {/* Left Navigation Column */}
        <nav
          aria-label="Portal links"
          className="col-span-2 min-w-0 flex flex-col space-y-1.5 text-[10px] sm:space-y-2 sm:text-xs"
        >
          {[
            {
              label: "Home",
              onClick: () =>
                setInfoNotice(
                  `${PORTAL_BRAND.appName} — ${PORTAL_BRAND.tagline} for Visa, CoS Allocation & Workforce Compliance.`
                ),
            },
            {
              label: "Log in",
              onClick: () => {
                setInfoNotice(null);
                document.getElementById("portal-user-id")?.focus();
              },
            },
            {
              label: "Contact",
              onClick: () =>
                setInfoNotice(
                  "Contact your SponsorPro System Administrator for account access or permissions support."
                ),
            },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="flex items-center gap-1 text-left font-normal whitespace-nowrap text-[#1e3c6e] hover:underline sm:gap-1.5"
            >
              <SkyNavArrowIcon />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Center Guidance + Login Table */}
        <main className="col-span-7 min-w-0 space-y-1.5 text-[10px] leading-snug text-slate-800 sm:space-y-2.5 sm:text-xs">
          <h1 className="text-xs font-bold text-[#0f2b56] sm:text-base">
            SMS log in
          </h1>

          <p>
            You must hold a sponsor licence to be able to log into SMS.
          </p>

          <p>
            If you don&apos;t hold a licence or you want to add a route to an
            existing licence, please use the{" "}
            <button
              type="button"
              onClick={() =>
                setInfoNotice(
                  "Accounts are provisioned by your System Administrator through the portal user management workflow."
                )
              }
              className="text-[#12325f] underline hover:text-[#0d2446]"
            >
              sponsor application
            </button>
            .
          </p>

          <p>
            To log into SMS, enter your SMS user ID and password. You{" "}
            <strong className="font-bold text-[#0f2b56]">MUST</strong> be an
            appointed Level 1 or 2 user to access SMS and to use any functions
            in the system. Misuse of SMS user IDs may lead to action being
            taken against you.
          </p>

          <p>
            If you are copying and pasting your user ID and/or password, please
            ensure that spaces are not included at the end. If you enter an
            incorrect user ID or password three times, your account will be
            locked for approximately 20 minutes. If this occurs, you should try
            again later.
          </p>

          <p>
            You must have Javascript enabled on your browser and a PDF viewer
            installed to use some functions in SMS.
          </p>

          <p className="font-bold text-[#0f2b56]">
            You must never share your SMS user ID and/or password with another
            person. Misuse of SMS user IDs and/or passwords may lead to action
            being taken against you.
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
              <div className="border-b border-slate-300 bg-[#d8dbe0] px-2 py-1 text-[11px] font-bold text-[#0f2b56] sm:px-3 sm:text-xs">
                Portal log in
              </div>
              <div className="space-y-2 px-2 py-2 sm:px-3 sm:py-2.5">
                <div className="grid grid-cols-12 items-center gap-1">
                  <label
                    htmlFor="portal-user-id"
                    className="col-span-4 text-[10px] text-slate-800 sm:text-xs"
                  >
                    User ID:
                  </label>
                  <div className="col-span-8 min-w-0">
                    <input
                      id="portal-user-id"
                      type="text"
                      required
                      autoComplete="username"
                      value={userId}
                      onChange={(e) => setUserId(e.target.value)}
                      className="w-full min-w-0 border border-slate-700 bg-white px-1.5 py-1 text-[10.5px] text-slate-900 focus:ring-1 focus:ring-[#12325f] focus:outline-none sm:px-2 sm:text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-1">
                  <label
                    htmlFor="portal-password"
                    className="col-span-4 text-[10px] text-slate-800 sm:text-xs"
                  >
                    Password:
                  </label>
                  <div className="col-span-8 flex min-w-0 items-center gap-1 sm:gap-1.5">
                    <input
                      id="portal-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-w-0 border border-slate-400 bg-white px-1.5 py-1 text-[10.5px] text-slate-900 focus:border-slate-700 focus:ring-1 focus:ring-[#12325f] focus:outline-none sm:px-2 sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="shrink-0 border border-slate-400 bg-white px-1.5 py-1 text-[10px] text-slate-700 hover:bg-slate-100 sm:px-2 sm:text-xs"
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
                className="bg-[#12325f] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0d2446] disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 sm:py-1.5 sm:text-xs"
              >
                {busy ? "Logging in..." : "Log in"}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={busy}
                className="bg-[#12325f] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0d2446] disabled:opacity-60 sm:px-4 sm:py-1.5 sm:text-xs"
              >
                Cancel
              </button>
            </div>
          </form>
        </main>

        {/* Right SEE ALSO Sidebar */}
        <aside className="col-span-3 min-w-0 text-[9.5px] leading-tight sm:text-xs">
          <div className="border border-[#c9dced] bg-[#e9f3fa]">
            <div className="flex items-center justify-between gap-1 border-b border-[#c9dced] bg-gradient-to-b from-[#d8dde4] via-[#eef1f5] to-[#e4e8ee] px-1.5 py-1 font-bold tracking-wide text-[#0f2b56] sm:px-3 sm:py-1.5">
              <span className="truncate">SEE ALSO</span>
              <SeeAlsoInfoIcon />
            </div>
            <ul className="divide-y divide-[#d4e5f3] text-[#1c4375]">
              <li>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      "Sponsorship includes Worker Directory, CoS Quotas, Visa Applications, Document Vault, Reports (PDF/Excel), and automated 90/60/30/7-day expiry alerts."
                    )
                  }
                  className="flex w-full items-start gap-1.5 px-1.5 py-1.5 text-left hover:bg-[#e3eff9] sm:gap-2 sm:px-3 sm:py-2"
                >
                  <svg
                    viewBox="0 0 6 8"
                    className="mt-1 h-2 w-1.5 shrink-0"
                    aria-hidden="true"
                  >
                    <rect x="0" y="1" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="1.5" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="0" y="4" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="3" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                  </svg>
                  <span className="min-w-0 break-words">
                    Sponsor guidance and SMS User Guides (opens in a new window)
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      "Information for sponsors: manage Global Business Mobility CoS quotas, licence compliance, and worker visas in one dashboard."
                    )
                  }
                  className="flex w-full items-start gap-1.5 px-1.5 py-1.5 text-left hover:bg-[#e3eff9] sm:gap-2 sm:px-3 sm:py-2"
                >
                  <svg
                    viewBox="0 0 6 8"
                    className="mt-1 h-2 w-1.5 shrink-0"
                    aria-hidden="true"
                  >
                    <rect x="0" y="1" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="1.5" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="0" y="4" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="3" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                  </svg>
                  <span className="min-w-0 break-words">
                    Information for sponsors (opens in a new window)
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      "Accessibility Statement: keyboard navigation, semantic contrast, and responsive layouts are supported across all portal workflows."
                    )
                  }
                  className="flex w-full items-start gap-1.5 px-1.5 py-1.5 text-left hover:bg-[#e3eff9] sm:gap-2 sm:px-3 sm:py-2"
                >
                  <svg
                    viewBox="0 0 6 8"
                    className="mt-1 h-2 w-1.5 shrink-0"
                    aria-hidden="true"
                  >
                    <rect x="0" y="1" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="1.5" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="0" y="4" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="3" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                  </svg>
                  <span className="min-w-0 break-words">
                    Accessibility Statement (opens in a new window)
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      "Cookie Statement: essential session storage and authentication tokens are used strictly for portal security and preference persistence."
                    )
                  }
                  className="flex w-full items-start gap-1.5 px-1.5 py-1.5 text-left hover:bg-[#e3eff9] sm:gap-2 sm:px-3 sm:py-2"
                >
                  <svg
                    viewBox="0 0 6 8"
                    className="mt-1 h-2 w-1.5 shrink-0"
                    aria-hidden="true"
                  >
                    <rect x="0" y="1" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="1.5" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="0" y="4" width="1.5" height="1.5" fill="#7dc5eb" />
                    <rect x="3" y="2.5" width="1.5" height="1.5" fill="#7dc5eb" />
                  </svg>
                  <span className="min-w-0 break-words">
                    Cookie Statement (opens in a new window)
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
