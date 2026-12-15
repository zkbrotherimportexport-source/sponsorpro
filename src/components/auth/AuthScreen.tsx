"use client";

import { useState } from "react";
import {
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Phone,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ZK_BRAND } from "@/lib/constants";

export function AuthScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : "Sign in failed";
      if (raw.includes("auth/invalid-credential")) {
        setError("Invalid email or password. Please try again.");
      } else if (raw.includes("auth/user-disabled")) {
        setError("This account has been disabled. Contact your administrator.");
      } else if (raw.includes("auth/too-many-requests")) {
        setError("Too many failed attempts. Please wait a few minutes.");
      } else if (raw.includes("auth/operation-not-allowed")) {
        setError("Sign-in method is currently unavailable. Contact your administrator.");
      } else {
        setError("Unable to sign in. Please verify your credentials.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f4f7fb] p-3 sm:p-6">
      <div className="grid w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl md:grid-cols-12">
        {/* Compact Brand Panel */}
        <div className="relative flex flex-col justify-between bg-[#1a365d] px-5 py-4 text-white sm:px-7 sm:py-6 md:col-span-5 md:py-8">
          <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-[#d4af37] via-[#f6e05e] to-[#d4af37]" />

          <div className="flex items-center gap-3 md:flex-col md:items-start md:gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-md ring-2 ring-[#d4af37]/70 md:h-14 md:w-14 md:rounded-2xl md:p-1.5">
              <img
                src={ZK_BRAND.logoPath}
                alt="ZK Brothers"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white md:text-2xl">
                {ZK_BRAND.companyName}
              </h1>
              <p className="text-xs font-medium text-[#f6e05e] md:mt-0.5 md:text-sm">
                {ZK_BRAND.appName} Portal
              </p>
            </div>
          </div>

          <p className="mt-4 hidden text-xs leading-relaxed text-slate-200 md:block">
            Visa, Certificate of Sponsorship &amp; Workforce Compliance System for{" "}
            <strong className="text-white">{ZK_BRAND.legalEntity}</strong>.
          </p>

          <div className="mt-4 hidden space-y-1.5 border-t border-white/15 pt-4 text-[11px] text-slate-300 md:block">
            <a
              href={ZK_BRAND.website}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[#f6e05e] hover:underline"
            >
              <Globe className="h-3.5 w-3.5" />
              zkbrothers.uk
            </a>
            <div className="flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 text-[#d4af37]" />
              <span>{ZK_BRAND.phone}</span>
            </div>
          </div>
        </div>

        {/* Clean Single-Screen Sign-In Form */}
        <div className="flex flex-col justify-center px-5 py-6 sm:px-8 sm:py-8 md:col-span-7">
          <div>
            <h2 className="text-lg font-bold text-slate-900 sm:text-xl">
              Sign in to SponsorPro
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Enter your email and password to access the management dashboard.
            </p>
          </div>

          {error && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            <div>
              <label
                htmlFor="signin-email"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Work Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-2.5 left-3.5 h-4 w-4 text-slate-400" />
                <input
                  id="signin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@zkbrothers.uk"
                  className="w-full rounded-xl border border-slate-300 py-2 pr-3.5 pl-10 text-sm focus:border-[#1a365d] focus:ring-2 focus:ring-[#1a365d]/15 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="signin-password"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-2.5 left-3.5 h-4 w-4 text-slate-400" />
                <input
                  id="signin-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 py-2 pr-10 pl-10 text-sm focus:border-[#1a365d] focus:ring-2 focus:ring-[#1a365d]/15 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-2.5 right-3 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-[#1a365d] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#13294b] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4 text-[#d4af37]" />
              {busy ? "Signing In..." : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
