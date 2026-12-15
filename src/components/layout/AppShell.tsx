"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  ChevronRight,
  ExternalLink,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { ZK_BRAND } from "@/lib/constants";
import { StatusBadge } from "@/components/ui/Badge";
import { cn, formatDate, getDaysUntilExpiry } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", shortLabel: "Home", icon: LayoutDashboard },
  { href: "/workers", label: "Workers", shortLabel: "Workers", icon: Users },
  { href: "/cos", label: "Worker CoS", shortLabel: "CoS", icon: Award },
  { href: "/applications", label: "Applications", shortLabel: "Apps", icon: FileCheck2 },
  { href: "/reports", label: "Reports", shortLabel: "Reports", icon: BarChart3 },
  { href: "/alerts", label: "Alerts / Messages", shortLabel: "Alerts", icon: Bell },
  { href: "/settings", label: "Settings", shortLabel: "Settings", icon: Settings },
];

const MOBILE_BAR_HREFS = ["/", "/workers", "/cos", "/applications", "/alerts"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, firebaseUser, permissions, logout, permissionError, refreshProfile } =
    useAuth();
  const {
    alerts,
    workers,
    cosAllocations,
    applications,
    syncing,
    syncError,
    globalSearch,
    setGlobalSearch,
    retrySync,
  } = useData();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const quickAddRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("sponsorpro_sidebar_collapsed");
      if (saved === "1") setSidebarCollapsed(true);
    } catch {
      // ignore storage unavailable
    }
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("sponsorpro_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Ctrl+K / Cmd+K focuses global search; Escape closes popovers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      } else if (e.key === "Escape") {
        setSearchFocused(false);
        setNotifOpen(false);
        setQuickAddOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchWrapRef.current && !searchWrapRef.current.contains(target)) {
        setSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (quickAddRef.current && !quickAddRef.current.contains(target)) {
        setQuickAddOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, []);

  const unreadAlerts = useMemo(() => alerts.filter((a) => !a.read), [alerts]);
  const urgentWorkers = useMemo(
    () =>
      workers
        .map((w) => ({ worker: w, days: getDaysUntilExpiry(w.visaExpiry) }))
        .filter((item) => item.days !== null && item.days <= 30)
        .sort((a, b) => (a.days ?? 999) - (b.days ?? 999)),
    [workers]
  );

  const totalBadge = Math.max(unreadAlerts.length, urgentWorkers.length);
  const hasSyncIssue = Boolean(permissionError || syncError);

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.href === "/"
        ? pathname === "/"
        : pathname === item.href || pathname.startsWith(`${item.href}/`)
    ) || NAV_ITEMS[0];

  // Global cross-module quick-jump search results
  const quickSearchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return null;
    const matchedWorkers = workers
      .filter((w) =>
        `${w.fullName} ${w.employeeCode} ${w.passportNumber} ${w.cosNumber} ${w.email}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 4);
    const matchedCos = cosAllocations
      .filter((c) =>
        `${c.cosNumber} ${c.workerName} ${c.jobTitle}`.toLowerCase().includes(q)
      )
      .slice(0, 3);
    const matchedApps = applications
      .filter((a) =>
        `${a.referenceNumber} ${a.workerName} ${a.visaRoute}`.toLowerCase().includes(q)
      )
      .slice(0, 3);
    return {
      workers: matchedWorkers,
      cos: matchedCos,
      apps: matchedApps,
      total: matchedWorkers.length + matchedCos.length + matchedApps.length,
    };
  }, [globalSearch, workers, cosAllocations, applications]);

  const renderSidebarLinks = (collapsed: boolean, onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1 px-2.5 py-4" aria-label="Main navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            className={cn(
              "group relative flex items-center rounded-xl py-2.5 text-sm font-medium transition-all",
              collapsed ? "justify-center px-2" : "justify-between px-3.5",
              active
                ? "bg-[#1a365d] text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 hover:text-[#1a365d]"
            )}
          >
            <span className="flex items-center gap-3">
              <Icon
                className={cn(
                  "h-4.5 w-4.5 shrink-0 transition",
                  active
                    ? "text-[#d4af37]"
                    : "text-slate-400 group-hover:text-[#1a365d]"
                )}
              />
              {!collapsed && <span>{item.label}</span>}
            </span>
            {!collapsed && item.href === "/alerts" && totalBadge > 0 && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                  active
                    ? "bg-[#d4af37] text-[#0f2544]"
                    : "bg-rose-100 text-rose-700"
                )}
              >
                {totalBadge}
              </span>
            )}
            {collapsed && item.href === "/alerts" && totalBadge > 0 && (
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-rose-500" />
            )}
          </Link>
        );
      })}
    </nav>
  );

  const sidebarWidthClass = sidebarCollapsed ? "lg:w-[76px]" : "lg:w-[260px]";
  const mainOffsetClass = sidebarCollapsed ? "lg:pl-[76px]" : "lg:pl-[260px]";

  return (
    <div className="min-h-screen bg-[#f4f7fb] text-slate-900">
      {/* Desktop Fixed Left Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-slate-200 bg-white transition-all duration-200 lg:flex",
          sidebarWidthClass
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            "flex h-16 items-center border-b border-slate-200",
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
              <img
                src={ZK_BRAND.logoPath}
                alt="ZK Brothers"
                className="h-full w-full object-contain"
              />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-bold tracking-tight text-[#1a365d]">
                    {ZK_BRAND.companyName}
                  </span>
                  <span className="rounded bg-[#d4af37]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#8a6d14]">
                    PRO
                  </span>
                </div>
                <p className="truncate text-[11px] text-slate-500">
                  SponsorPro Compliance
                </p>
              </div>
            )}
          </Link>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <button
            type="button"
            onClick={toggleSidebar}
            className="mx-auto mt-2.5 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}

        {renderSidebarLinks(sidebarCollapsed)}

        {/* Business Card + User Footer */}
        <div className="border-t border-slate-200 p-3 space-y-2.5">
          {!sidebarCollapsed && (
            <a
              href={ZK_BRAND.website}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 transition hover:border-[#1a365d]/30 hover:text-[#1a365d]"
            >
              <span className="font-medium truncate">zkbrothers.uk</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </a>
          )}

          <div
            className={cn(
              "flex items-center rounded-xl border border-slate-200 bg-white p-2",
              sidebarCollapsed ? "justify-center" : "justify-between gap-2"
            )}
          >
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {profile?.fullName || firebaseUser?.email || "Compliance User"}
                </p>
                {profile?.role && (
                  <div className="mt-1 flex items-center gap-1.5">
                    <StatusBadge
                      label={profile.role}
                      dot={false}
                      className="px-2 py-0 text-[10px]"
                    />
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              title="Sign Out"
              aria-label="Sign Out"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <div className="flex items-center gap-2.5">
                <img
                  src={ZK_BRAND.logoPath}
                  alt="ZK Brothers"
                  className="h-9 w-9 rounded-lg border border-slate-200 object-contain p-0.5"
                />
                <div>
                  <div className="text-sm font-bold text-[#1a365d]">
                    ZK Brothers
                  </div>
                  <div className="text-[11px] text-slate-500">SponsorPro</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(false, () => setMobileMenuOpen(false))}
            <div className="border-t border-slate-200 p-4 space-y-2">
              <div className="text-xs text-slate-600 truncate">
                {profile?.fullName || firebaseUser?.email}
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-semibold text-rose-700"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className={cn("flex min-h-screen flex-col transition-all duration-200", mainOffsetClass)}>
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex flex-1 items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <Link
              href="/"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs lg:hidden"
              aria-label="SponsorPro Dashboard"
            >
              <img
                src={ZK_BRAND.logoPath}
                alt="SponsorPro"
                className="h-full w-full object-contain"
              />
            </Link>

            <div className="hidden items-center gap-1.5 text-xs font-semibold text-slate-500 xl:flex shrink-0">
              <img
                src={ZK_BRAND.logoPath}
                alt=""
                className="h-4 w-4 object-contain"
              />
              <span>SponsorPro</span>
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              <currentNav.icon className="h-3.5 w-3.5 text-[#1a365d]" />
              <span className="text-[#1a365d]">{currentNav.label}</span>
            </div>

            {/* Global Search + Quick Jump Popover */}
            <div ref={searchWrapRef} className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={globalSearch}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setGlobalSearch(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search workers, CoS, applications... (Ctrl+K)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-xs text-slate-800 placeholder:text-slate-400 transition focus:border-[#1a365d] focus:bg-white focus:outline-none sm:text-sm"
              />
              {globalSearch && (
                <button
                  type="button"
                  onClick={() => setGlobalSearch("")}
                  aria-label="Clear search"
                  className="absolute top-2 right-2.5 rounded p-0.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {searchFocused && quickSearchResults && (
                <div className="absolute left-0 right-0 top-12 z-40 max-h-80 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                  {quickSearchResults.total === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-slate-500">
                      No matching records for &ldquo;{globalSearch}&rdquo;
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {quickSearchResults.workers.length > 0 && (
                        <div>
                          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Workers
                          </div>
                          {quickSearchResults.workers.map((w) => (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => {
                                setSearchFocused(false);
                                router.push(`/workers?focus=${w.id}`);
                              }}
                              className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left hover:bg-slate-50"
                            >
                              <div>
                                <div className="font-semibold text-slate-900">{w.fullName}</div>
                                <div className="text-[11px] text-slate-500">
                                  {w.employeeCode} · {w.jobTitle}
                                </div>
                              </div>
                              <StatusBadge label={w.visaStatus} dot={false} />
                            </button>
                          ))}
                        </div>
                      )}
                      {quickSearchResults.cos.length > 0 && (
                        <div>
                          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Worker CoS
                          </div>
                          {quickSearchResults.cos.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setSearchFocused(false);
                                router.push("/cos");
                              }}
                              className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left hover:bg-slate-50"
                            >
                              <div>
                                <div className="font-mono font-bold text-[#1a365d]">
                                  {c.cosNumber}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {c.workerName || "Unassigned"} · {c.jobTitle}
                                </div>
                              </div>
                              <StatusBadge label={c.status} dot={false} />
                            </button>
                          ))}
                        </div>
                      )}
                      {quickSearchResults.apps.length > 0 && (
                        <div>
                          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Applications
                          </div>
                          {quickSearchResults.apps.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                setSearchFocused(false);
                                router.push("/applications");
                              }}
                              className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left hover:bg-slate-50"
                            >
                              <div>
                                <div className="font-mono font-bold text-[#1a365d]">
                                  {a.referenceNumber}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {a.workerName} · {a.visaRoute}
                                </div>
                              </div>
                              <StatusBadge label={a.status} dot={false} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Create Menu */}
            {permissions.canCreateEditWorkers && (
              <div ref={quickAddRef} className="relative hidden sm:block">
                <button
                  type="button"
                  onClick={() => setQuickAddOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#13294b]"
                >
                  <Plus className="h-3.5 w-3.5 text-[#d4af37]" />
                  <span>Quick Add</span>
                </button>
                {quickAddOpen && (
                  <div className="absolute right-0 top-11 z-40 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl text-xs">
                    <Link
                      href="/workers?action=new"
                      onClick={() => setQuickAddOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1a365d]"
                    >
                      <Users className="h-3.5 w-3.5 text-[#1a365d]" />
                      Add Sponsored Worker
                    </Link>
                    {permissions.canManageCos && (
                      <Link
                        href="/cos?action=new"
                        onClick={() => setQuickAddOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1a365d]"
                      >
                        <Award className="h-3.5 w-3.5 text-[#d4af37]" />
                        Allocate CoS
                      </Link>
                    )}
                    <Link
                      href="/applications?action=new"
                      onClick={() => setQuickAddOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-[#1a365d]"
                    >
                      <FileCheck2 className="h-3.5 w-3.5 text-sky-600" />
                      Start Application
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Sync Status Pill */}
            <div className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600 md:inline-flex">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  hasSyncIssue
                    ? "bg-rose-500"
                    : syncing
                      ? "animate-pulse bg-amber-500"
                      : "bg-emerald-500"
                )}
              />
              <span>
                {hasSyncIssue ? "Sync Paused" : syncing ? "Syncing..." : "Live Sync"}
              </span>
              {hasSyncIssue && (
                <button
                  type="button"
                  onClick={() => {
                    void refreshProfile();
                    retrySync();
                  }}
                  className="ml-1 inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1a365d] shadow-xs hover:bg-slate-100"
                >
                  <RefreshCw className="h-2.5 w-2.5" />
                  Retry
                </button>
              )}
            </div>

            {/* Bell Notifications Popover */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-[#1a365d]"
                title="Alerts & Expiry Reminders"
                aria-label="Notifications"
              >
                <Bell className="h-4.5 w-4.5" />
                {totalBadge > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white tabular-nums">
                    {totalBadge}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 z-40 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                    <span className="text-xs font-bold text-slate-900">
                      Urgent Compliance Alerts
                    </span>
                    <Link
                      href="/alerts"
                      onClick={() => setNotifOpen(false)}
                      className="text-[11px] font-semibold text-[#1a365d] hover:underline"
                    >
                      Open Alerts →
                    </Link>
                  </div>
                  <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                    {urgentWorkers.length === 0 && unreadAlerts.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        No urgent alerts or expiries within 30 days.
                      </div>
                    ) : (
                      urgentWorkers.slice(0, 5).map(({ worker, days }) => (
                        <Link
                          key={worker.id}
                          href={`/workers?focus=${worker.id}`}
                          onClick={() => setNotifOpen(false)}
                          className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-slate-50"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {worker.fullName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Visa expires {formatDate(worker.visaExpiry)}
                            </div>
                          </div>
                          <StatusBadge
                            label={
                              days !== null && days < 0
                                ? `Expired ${Math.abs(days)}d`
                                : `${days}d`
                            }
                            tone={days !== null && days <= 7 ? "rose" : "amber"}
                          />
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Inactive User / Sync Permission Warning */}
        {profile && !profile.active && (
          <div className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 sm:px-6">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Your user account is currently deactivated. Contact a ZK Brothers
                Admin to restore access.
              </span>
            </div>
          </div>
        )}

        {hasSyncIssue && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 sm:px-6">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  {permissionError ||
                    syncError ||
                    "Database synchronization is currently paused. Records cannot be saved until access is restored."}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  void refreshProfile();
                  retrySync();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Sync
              </button>
            </div>
          </div>
        )}

        {/* Page Body */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 pb-24 sm:px-6 sm:py-6 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Quick Nav (includes Alerts badge!) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 py-1.5 backdrop-blur lg:hidden"
        aria-label="Mobile quick navigation"
      >
        {NAV_ITEMS.filter((item) => MOBILE_BAR_HREFS.includes(item.href)).map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "relative flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium",
                active ? "text-[#1a365d] font-semibold" : "text-slate-500"
              )}
            >
              <Icon className={cn("h-4.5 w-4.5", active && "text-[#d4af37]")} />
              <span className="truncate max-w-[56px]">{item.shortLabel}</span>
              {item.href === "/alerts" && totalBadge > 0 && (
                <span className="absolute top-0.5 right-1 h-2 w-2 rounded-full bg-rose-600" />
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
