"use client";

import { ShieldOff, LogOut } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { AuthScreen } from "./AuthScreen";
import { AppShell } from "@/components/layout/AppShell";
import { PORTAL_BRAND } from "@/lib/constants";

export function ProtectedApp({ children }: { children: React.ReactNode }) {
  const { firebaseUser, profile, loading, logout } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f4f7fb] p-6">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
          <img
            src={PORTAL_BRAND.logoPath}
            alt={PORTAL_BRAND.appName}
            className="h-full w-full object-contain"
          />
        </div>
        <div className="mt-4 flex items-center gap-2 text-sm font-medium text-slate-600">
          <span className="h-2 w-2 animate-ping rounded-full bg-[#1a365d]" />
          Loading UK Visas &amp; Immigration...
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthScreen />;
  }

  if (profile && !profile.active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7fb] p-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-lg">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
            <ShieldOff className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            Account Access Suspended
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
            Your UK Visas &amp; Immigration account ({profile.email}) is currently deactivated by an
            administrator. Contact your System Administrator to restore access.
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1a365d] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#13294b]"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
