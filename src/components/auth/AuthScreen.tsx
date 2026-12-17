"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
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

const PORTAL_WIDTH = 760;

export function AuthScreen() {
  const { signIn } = useAuth();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [activePage, setActivePage] = useState<"login" | "home">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const portalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateScale = () => {
      const vw = window.innerWidth;
      if (vw < PORTAL_WIDTH + 16) {
        setScale(Math.max(0.35, (vw - 12) / PORTAL_WIDTH));
      } else {
        setScale(1);
      }
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, []);

  useEffect(() => {
    const el = portalRef.current;
    if (!el) return;
    const updateHeight = () => setContentHeight(el.offsetHeight);
    updateHeight();
    if (typeof ResizeObserver !== "undefined") {
      const obs = new ResizeObserver(updateHeight);
      obs.observe(el);
      return () => obs.disconnect();
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    const formData = new FormData(e.currentTarget);
    const submittedId = String(formData.get("username") ?? userId).trim();
    const submittedPassword = String(formData.get("password") ?? password);
    const submittedCandidates = resolveSignInCandidates(submittedId);

    if (submittedId !== userId) setUserId(submittedId);
    if (submittedPassword !== password) setPassword(submittedPassword);

    if (!submittedId || !submittedPassword) {
      setError("Please enter both your User ID and password.");
      return;
    }

    setBusy(true);
    try {
      let lastErr: unknown = null;
      for (let i = 0; i < submittedCandidates.length; i++) {
        try {
          await signIn(submittedCandidates[i], submittedPassword);
          return;
        } catch (err: unknown) {
          lastErr = err;
          const sig = getAuthErrorSignature(err);
          const canRetryAlias =
            i < submittedCandidates.length - 1 &&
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
      } else if (sig.includes("auth/unauthorized-domain")) {
        setError(
          "This domain is not authorized for sign-in. Add the deployed domain to Authorized Domains in your authentication settings."
        );
      } else if (sig.includes("auth/network-request-failed")) {
        setError("Network error while contacting the sign-in service. Please try again.");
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

  const goToLogin = () => {
    setActivePage("login");
    setError(null);
    setInfoNotice(null);
    requestAnimationFrame(() => {
      document.getElementById("portal-user-id")?.focus();
    });
  };

  return (
    <div className="min-h-dvh overflow-x-hidden bg-white py-1 text-slate-900 sm:py-2">
      <div
        className="mx-auto overflow-hidden"
        style={{
          width: scale < 1 ? `${Math.round(PORTAL_WIDTH * scale)}px` : `${PORTAL_WIDTH}px`,
          height: scale < 1 && contentHeight ? `${Math.ceil(contentHeight * scale)}px` : "auto",
        }}
      >
        <div
          ref={portalRef}
          style={{
            width: `${PORTAL_WIDTH}px`,
            transform: scale < 1 ? `scale(${scale})` : undefined,
            transformOrigin: "top left",
          }}
          className="flex flex-col bg-white"
        >
          {/* Top Brand Header */}
          <header className="w-full bg-white">
            <div className="flex items-center px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <img
                  src={PORTAL_BRAND.logoPath}
                  alt="UK Visas & Immigration"
                  className="h-11 w-11 shrink-0 object-contain"
                />
                <div className="min-w-0">
                  <div className="truncate text-[22px] font-normal leading-tight tracking-tight text-slate-900">
                    UK Visas &amp; Immigration
                  </div>
                </div>
              </div>
            </div>

            {/* Classic Stepped Blue Architectural Header & Breadcrumb Strip */}
            <div className="w-full px-3">
              {/* Upper stepped double blue line */}
              <svg
                viewBox="0 0 1000 13"
                preserveAspectRatio="none"
                className="block h-[12px] w-full"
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
              <div className="bg-[#12325f] px-4 py-1 text-[11px] text-white">
                {activePage === "home"
                  ? "You are here > Sponsorship management system > SMS"
                  : "You are here > Sponsorship management system > SMS log in"}
              </div>

              {/* Lower stepped left ledge */}
              <svg
                viewBox="0 0 1000 7"
                preserveAspectRatio="none"
                className="block h-[6px] w-full"
                aria-hidden="true"
              >
                <path d="M0,0 H732 L722,7 H0 Z" fill="#12325f" />
              </svg>
            </div>
          </header>

          {/* Main 3-Column Fixed-Width Portal Layout */}
          <div className="grid w-full grid-cols-[148px_1fr_175px] items-start gap-3 px-3 py-3.5">
            {/* Left Navigation Column */}
            <nav
              aria-label="Portal links"
              className="flex min-w-0 flex-col space-y-1.5 pt-0.5 text-[12px]"
            >
          {[
            {
              label: "Home",
              onClick: () => {
                setActivePage("home");
                setError(null);
                setInfoNotice(null);
              },
            },
            {
              label: "Log in",
              onClick: goToLogin,
            },
            {
              label: "Contact",
              onClick: () =>
                setInfoNotice(
                  "Contact your UK Visas & Immigration System Administrator for account access or permissions support."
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

        {/* Center Guidance + Login Table / Home Page */}
        <main className="min-w-0 space-y-2 text-[12px] leading-[1.35] text-[#222222]">
          {activePage === "home" ? (
            <>
              <h1 className="text-[15px] font-bold text-[#0f2b56]">
                Sponsorship management system (SMS)
              </h1>

              <p>
                Welcome to SMS. You must hold a sponsor licence to be able to
                log in to SMS. If you do not hold a licence, or you want to add
                a route to an existing licence, please use the{" "}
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

              <div className="pt-0.5 leading-[1.4]">
                <div>
                  <button
                    type="button"
                    onClick={goToLogin}
                    className="font-bold text-[#0f2b56] underline hover:text-[#0d2446]"
                  >
                    Log in
                  </button>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      setInfoNotice(
                        "SMS Help: Select Log in and enter your assigned Level 1 or Level 2 User ID and password. Contact your System Administrator if you require assistance."
                      )
                    }
                    className="text-[#12325f] underline hover:text-[#0d2446]"
                  >
                    Help (opens in a new window)
                  </button>{" "}
                  <button
                    type="button"
                    onClick={goToLogin}
                    className="text-[#12325f] underline hover:text-[#0d2446]"
                  >
                    Log in
                  </button>
                </div>
              </div>

              <p className="pt-1">
                Log in to SMS using your assigned user ID and password.
              </p>

              {infoNotice && (
                <div className="border border-[#c9dced] bg-[#eef5fb] px-2.5 py-1.5 text-xs text-[#12325f]">
                  {infoNotice}
                </div>
              )}
            </>
          ) : (
            <>
              <h1 className="text-[15px] font-bold text-[#0f2b56]">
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

          <div className="pt-0.5">
            <button
              type="button"
              onClick={() =>
                setInfoNotice(
                  "Password resets are handled by your portal System Administrator."
                )
              }
              className="text-left leading-tight text-[#12325f] underline hover:text-[#0d2446]"
            >
              Forgotten your
              <br />
              password?
            </button>
          </div>

          {/* Compact Two-Tone Login Box */}
          <form onSubmit={handleSubmit} className="space-y-2">
            {error && (
              <div
                role="alert"
                className="border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-800"
              >
                {error}
              </div>
            )}

            {infoNotice && (
              <div className="border border-[#c9dced] bg-[#eef5fb] px-2.5 py-1.5 text-xs text-[#12325f]">
                {infoNotice}
              </div>
            )}

            <div className="bg-[#e6e6e6]">
              <div className="bg-[#d6d6d6] px-2.5 py-1 text-[12px] font-bold text-[#222222]">
                SMS log in
              </div>
              <div className="space-y-1.5 px-2.5 py-2">
                <div className="grid grid-cols-12 items-center gap-1">
                  <label
                    htmlFor="portal-user-id"
                    className="col-span-5 text-[12px] text-[#222222]"
                  >
                    User ID:
                  </label>
                  <div className="col-span-7 min-w-0">
                    <input
                      id="portal-user-id"
                      name="username"
                      type="text"
                      required
                      autoComplete="username"
                      value={userId}
                      onChange={(e) => setUserId(e.target.value)}
                      className="w-full max-w-[165px] min-w-0 border-[1.5px] border-black bg-white px-1.5 py-0.5 text-xs text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-1">
                  <label
                    htmlFor="portal-password"
                    className="col-span-5 text-[12px] text-[#222222]"
                  >
                    Password:
                  </label>
                  <div className="col-span-7 min-w-0">
                    <div className="relative w-full max-w-[165px]">
                      <input
                        id="portal-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full min-w-0 border border-[#999999] bg-white py-0.5 pr-6 pl-1.5 text-xs text-slate-900 focus:border-black focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        title={showPassword ? "Hide password" : "Show password"}
                        className="absolute inset-y-0 right-1 flex items-center text-slate-500 hover:text-slate-800"
                      >
                        {showPassword ? (
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-0.5">
              <button
                type="submit"
                disabled={busy}
                className="border border-[#0b2242] bg-[#12325f] px-3 py-1 text-[11px] font-bold text-white shadow-[inset_1px_1px_0_rgba(255,255,255,0.3)] transition hover:bg-[#0d2446] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? "Logging in..." : "Log in"}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={busy}
                className="border border-[#0b2242] bg-[#12325f] px-3 py-1 text-[11px] font-bold text-white shadow-[inset_1px_1px_0_rgba(255,255,255,0.3)] transition hover:bg-[#0d2446] disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </form>
            </>
          )}
        </main>

        {/* Right SEE ALSO Sidebar */}
        <aside className="min-w-0 text-[11.5px] leading-snug">
          <div className="border border-[#c9dced] bg-[#e9f3fa]">
            <div className="flex items-center justify-between gap-1 border-b border-[#c9dced] bg-gradient-to-b from-[#d8dde4] via-[#eef1f5] to-[#e4e8ee] px-2.5 py-1 font-bold tracking-wide text-[#0f2b56]">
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
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#e3eff9]"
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
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#e3eff9]"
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
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#e3eff9]"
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
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#e3eff9]"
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
      </div>
    </div>
  );
}
