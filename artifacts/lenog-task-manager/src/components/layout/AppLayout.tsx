import { Link, useLocation } from "wouter";
import { TutorialButton } from "@workspace/tms-tutorial";
import { useAuth } from "@workspace/replit-auth-web";
import { useRoleAccess } from "@/hooks/useRoleAccess";
import { useGetCurrentAuthUser, getGetCurrentAuthUserQueryKey } from "@workspace/api-client-react";
import { LogOut, Menu, Settings2, Lock, ShieldAlert, RefreshCw, Bell, ChevronDown, X, Sparkles, UserRoundX, Sun, Moon, Home, Code2, PanelLeft } from "lucide-react";
import { HiOutlineSquares2X2 as HiSquares2X2, HiOutlineFlag as HiFlag, HiOutlineQueueList as HiQueueList, HiOutlineInbox as HiInbox, HiOutlineArchiveBox as HiArchiveBox, HiOutlineCalendarDays as HiCalendarDays, HiOutlineRectangleStack as HiRectangleStack, HiOutlineCheckCircle as HiCheckCircle, HiOutlineUsers as HiUsers, HiOutlineShieldCheck as HiShieldCheck, HiOutlineStar as HiStar, HiOutlineCog6Tooth as HiCog6Tooth, HiOutlineUser as HiUser, HiOutlineBuildingOffice2 as HiBuildingOffice2, HiOutlineChartBarSquare as HiChartBarSquare, HiOutlineTableCells as HiTableCells, HiOutlineRectangleGroup as HiRectangleGroup, HiOutlineBriefcase as HiBriefcase, HiOutlineTrash as HiTrash } from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { useState, useEffect, useRef, useCallback } from "react";
import { useTheme } from "@/hooks/useTheme";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { LenogBrand } from "@/components/lenog/LenogUI";
import { AccessRequestPopup } from "@/components/AccessRequestPopup";
import { DueTaskPopup } from "@/components/DueTaskPopup";

// Lenog Operating System home (staff SSO portal). Override with VITE_SSO_PORTAL_URL.
const LENOG_PORTAL_URL =
  import.meta.env.VITE_SSO_PORTAL_URL ?? "https://lenog-operating-system.replit.app/app";

type AppNotification = {
  id: string;
  userId: string;
  taskId: string | null;
  message: string;
  read: boolean;
  createdAt: string;
};

async function fetchNotifications(): Promise<{ notifications: AppNotification[] }> {
  const res = await fetch("/api/notifications", { credentials: "include" });
  if (!res.ok) return { notifications: [] };
  return res.json() as Promise<{ notifications: AppNotification[] }>;
}

function NotificationChatBox({
  notifications,
  unreadCount,
  onMarkAllRead,
  onClose,
}: {
  notifications: AppNotification[];
  unreadCount: number;
  onMarkAllRead: () => void;
  onClose: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.97 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className="fixed bottom-6 right-6 z-50 w-80 flex flex-col rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700"
      style={{ maxHeight: "480px" }}
    >
      {/* Chat header */}
      <div className="flex items-center gap-3 px-4 py-3 shrink-0" style={{ background: "linear-gradient(135deg, #2E4D22 0%, #182813 100%)" }}>
        <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0">
          <Bell size={15} className="text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white leading-none">Notifications</p>
          {unreadCount > 0 ? (
            <p className="text-[10px] text-white/70 mt-0.5">{unreadCount} unread</p>
          ) : (
            <p className="text-[10px] text-white/70 mt-0.5">All caught up</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {unreadCount > 0 && (
            <button
              onClick={onMarkAllRead}
              className="text-[11px] text-white/80 hover:text-white font-medium px-2 py-0.5 rounded-md hover:bg-white/15 transition-colors"
            >
              Mark all read
            </button>
          )}
          <button
            onClick={onClose}
            className="w-6 h-6 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/20 transition-colors"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Message list — fixed height (~8 items), scrollable */}
      <div ref={listRef} className="h-[380px] overflow-y-auto bg-slate-50 dark:bg-slate-900 px-3 py-3 space-y-2">
        {notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-slate-400">
            <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-3">
              <Bell size={20} className="opacity-40" />
            </div>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">No notifications yet</p>
            <p className="text-xs text-slate-400 mt-1">Task assignments will appear here</p>
          </div>
        ) : (
          notifications.map((n) => (
            <div key={n.id} className="flex items-end gap-2">
              {/* Avatar bubble */}
              <div className="w-6 h-6 rounded-full bg-brand-500 flex items-center justify-center shrink-0 mb-0.5">
                <Bell size={10} className="text-white" />
              </div>
              {/* Message bubble */}
              <div className={`flex-1 rounded-2xl rounded-bl-sm px-3 py-2 shadow-sm ${n.read ? "bg-white dark:bg-slate-800" : "bg-brand-50 border border-brand-100"}`}>
                <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">{n.message}</p>
                <div className="flex items-center justify-between mt-1 gap-2">
                  <p className="text-[10px] text-slate-400">
                    {new Date(n.createdAt).toLocaleString("en-GB", {
                      day: "2-digit", month: "short",
                      hour: "2-digit", minute: "2-digit",
                    })}
                  </p>
                  {!n.read && (
                    <span className="w-1.5 h-1.5 rounded-full bg-brand-500 shrink-0" />
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Chat-style tail */}
      <div className="h-2 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-700/50 shrink-0" />
    </motion.div>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { isDark, toggle: toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const [location] = useLocation();
  const parametersActive = ["/parameters/departments", "/parameters/job-role", "/parameters/management"].includes(location);
  const settingsActive = location === "/users" || location.startsWith("/users/") || location.startsWith("/role-access") || location.startsWith("/settings/");
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(() => location.startsWith("/archive"));
  const [archiveMgmtOpen, setArchiveMgmtOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(() => location === "/meeting-tracker");
  const [strategicTrackerOpen, setStrategicTrackerOpen] = useState(() => location.startsWith("/strategic-goal-tracker"));
  const [workloadTrackerOpen, setWorkloadTrackerOpen] = useState(() => location.startsWith("/workload-tracker"));
  const [parametersOpen, setParametersOpen] = useState(() => parametersActive);
  const [settingsOpen, setSettingsOpen] = useState(() => settingsActive);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const { can } = useRoleAccess();

  const closeUserMenu = useCallback((e: MouseEvent) => {
    if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
      setUserMenuOpen(false);
    }
  }, []);

  useEffect(() => {
    if (userMenuOpen) document.addEventListener("mousedown", closeUserMenu);
    else document.removeEventListener("mousedown", closeUserMenu);
    return () => document.removeEventListener("mousedown", closeUserMenu);
  }, [userMenuOpen, closeUserMenu]);

  useEffect(() => {
    if (location.startsWith("/archive")) { setArchiveOpen(true); }
    if (location.startsWith("/archive/management")) { setArchiveMgmtOpen(true); }
    if (location === "/meeting-tracker") setManagementOpen(true);
    if (location.startsWith("/strategic-goal-tracker")) setStrategicTrackerOpen(true);
    if (location.startsWith("/workload-tracker")) setWorkloadTrackerOpen(true);
    if (parametersActive) setParametersOpen(true);
    if (settingsActive) setSettingsOpen(true);
  }, [location, parametersActive, settingsActive]);

  const { data: authData } = useGetCurrentAuthUser({
    query: { queryKey: getGetCurrentAuthUserQueryKey(), refetchInterval: 60_000 },
  });
  const currentUser = authData?.user ?? null;
  const currentUserRole = currentUser?.role ?? null;
  const formatRole = (role: string | null) =>
    role ? role.split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") : "—";
  const RoleIcon = currentUserRole === "super_admin" ? HiStar : currentUserRole === "admin" ? HiCog6Tooth : HiUser;

  type AccessSnapshot = { role: string | null; parentDeptId: string | null; subDeptId: string | null };
  const snapshotRef = useRef<AccessSnapshot | null>(null);
  const [sessionStale, setSessionStale] = useState(false);

  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  const { data: impersonationStatus, refetch: refetchImpersonation } = useQuery({
    queryKey: ["impersonation-status"],
    queryFn: async () => {
      const res = await fetch("/api/users/impersonation-status", { credentials: "include" });
      if (!res.ok) return { isImpersonating: false, originalUser: null };
      return res.json() as Promise<{ isImpersonating: boolean; originalUser: { firstName: string | null; lastName: string | null; email: string | null } | null }>;
    },
    refetchInterval: 30_000,
  });
  const baseVersionRef = useRef<string | null>(null);

  const [bellOpen, setBellOpen] = useState(false);
  const qc = useQueryClient();
  const { data: notifData } = useQuery({
    queryKey: ["notifications"],
    queryFn: fetchNotifications,
    refetchInterval: 30_000,
    enabled: !!user,
  });
  const notifications = notifData?.notifications ?? [];
  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAllRead = async () => {
    await fetch("/api/notifications/read-all", { method: "PATCH", credentials: "include" });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  useEffect(() => {
    if (!currentUser) return;
    const next: AccessSnapshot = {
      role: currentUser.role ?? null,
      parentDeptId: currentUser.parentDeptId ?? null,
      subDeptId: currentUser.subDeptId ?? null,
    };
    if (!snapshotRef.current) {
      snapshotRef.current = next;
      return;
    }
    const snap = snapshotRef.current;
    if (
      next.role !== snap.role ||
      next.parentDeptId !== snap.parentDeptId ||
      next.subDeptId !== snap.subDeptId
    ) {
      setSessionStale(true);
    }
  }, [currentUser]);

  useEffect(() => {
    const POLL_INTERVAL = 60_000;
    async function checkVersion() {
      try {
        const res = await fetch("/api/app-version", { credentials: "include" });
        if (!res.ok) return;
        const { version } = await res.json() as { version: string };
        if (!baseVersionRef.current) {
          baseVersionRef.current = version;
        } else if (version !== baseVersionRef.current) {
          setUpdateAvailable(true);
          setUpdateDismissed(false);
        }
      } catch {
      }
    }
    checkVersion();
    const id = setInterval(checkVersion, POLL_INTERVAL);
    return () => clearInterval(id);
  }, []);

  const navActive = "bg-white/15 text-white font-semibold border-l-2 border-emerald-400";
  const navInactive = "text-white/80 hover:bg-white/10 hover:text-white";
  const navSubInactive = "text-white/65 hover:bg-white/10 hover:text-white";

  const renderNavItems = ({ mobile = false }: { mobile?: boolean }) => (
    <>
      {/* ── Main group ── */}
      {can("dashboard") && (
        <Link
          href="/dashboard"
          className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location === "/dashboard" ? navActive : navInactive}`}
          onClick={() => setOpen(false)}
          data-testid="nav-dashboard"
        >
          <HiSquares2X2 size={17} />
          <span>Task MS Dashboard</span>
        </Link>
      )}
      {can("management") && (
        <>
          <div className={`flex items-center rounded-md transition-colors ${location.startsWith("/strategic-goal-tracker") ? navActive : navInactive}`}>
            <Link
              href="/strategic-goal-tracker"
              className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2"
              onClick={() => setOpen(false)}
              data-testid="nav-strategic-goal-tracker"
            >
              <HiChartBarSquare size={17} className="shrink-0" />
              <span className="leading-5">Strategic Goal Tracker</span>
            </Link>
            <button
              type="button"
              onClick={() => setStrategicTrackerOpen((value) => !value)}
              aria-label={`${strategicTrackerOpen ? "Collapse" : "Expand"} Strategic Goal Tracker`}
              aria-expanded={strategicTrackerOpen}
              aria-controls="strategic-goal-tracker-navigation"
              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md"
            >
              <ChevronDown size={15} className={`transition-transform duration-200 ${strategicTrackerOpen ? "rotate-0" : "-rotate-90"}`} />
            </button>
          </div>
          {strategicTrackerOpen && (
            <div id="strategic-goal-tracker-navigation">
              {[
                { path: "/strategic-goal-tracker/dso", label: "Department Strategic Objective", Icon: HiBuildingOffice2, testId: "nav-dso" },
                { path: "/strategic-goal-tracker/okr", label: "Objective Key Result", Icon: HiFlag, testId: "nav-okr" },
                { path: "/strategic-goal-tracker/action-plan", label: "Action Plan", Icon: HiCheckCircle, testId: "nav-action-plan" },
              ].map(({ path, label, Icon, testId }) => (
                <Link
                  key={path}
                  href={path}
                  className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === path ? navActive : navSubInactive}`}
                  onClick={() => setOpen(false)}
                  data-testid={testId}
                >
                  <Icon size={14} className="shrink-0" />
                  <span>{label}</span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
      {can("meeting_tracker") && (
        <>
          <button
            type="button"
            onClick={() => setManagementOpen((v) => !v)}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location === "/meeting-tracker" ? navActive : navInactive}`}
            data-testid="nav-management-group"
          >
            <HiBriefcase size={17} />
            <span className="flex-1 text-left">Management</span>
            <ChevronDown
              size={15}
              className={`shrink-0 transition-transform duration-200 ${managementOpen ? "rotate-0" : "-rotate-90"}`}
            />
          </button>
          {managementOpen && (
            <>
              {can("meeting_tracker") && (
                <Link
                  href="/meeting-tracker"
                  className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/meeting-tracker" ? navActive : navSubInactive}`}
                  onClick={() => setOpen(false)}
                  data-testid="nav-meeting-tracker"
                >
                  <HiCalendarDays size={14} />
                  <span>Meeting Tracker</span>
                </Link>
              )}
            </>
          )}
        </>
      )}
      {can("archive") && (
        <>
          <button
            type="button"
            onClick={() => setArchiveOpen((v) => !v)}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location.startsWith("/archive") ? navActive : navInactive}`}
            data-testid="nav-archive"
          >
            <HiArchiveBox size={17} />
            <span className="flex-1 text-left">Archive</span>
            <ChevronDown
              size={15}
              className={`shrink-0 transition-transform duration-200 ${archiveOpen ? "rotate-0" : "-rotate-90"}`}
            />
          </button>
          {archiveOpen && (
            <>
              {/* Management sub-group */}
              <button
                type="button"
                onClick={() => setArchiveMgmtOpen((v) => !v)}
                className={`w-full flex items-center gap-2 pl-7 pr-3 py-1.5 rounded-md transition-colors text-sm ${navSubInactive}`}
              >
                <HiRectangleGroup size={14} />
                <span className="flex-1 text-left">Management</span>
                <ChevronDown size={13} className={`shrink-0 transition-transform duration-200 ${archiveMgmtOpen ? "rotate-0" : "-rotate-90"}`} />
              </button>
              {archiveMgmtOpen && (
                <Link
                  href="/archive/management/attendance-pl"
                  className={`flex items-center gap-3 pl-12 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/archive/management/attendance-pl" ? navActive : navSubInactive}`}
                  onClick={() => setOpen(false)}
                >
                  <HiCalendarDays size={14} />
                  <span>Attendance &amp; PL</span>
                </Link>
              )}

              <Link
                href="/archive/master-list"
                className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/archive/master-list" ? navActive : navSubInactive}`}
                onClick={() => setOpen(false)}
                data-testid="nav-archive-master-list"
              >
                <HiCheckCircle size={14} />
                <span>Master List (Complete)</span>
              </Link>
              {(currentUserRole === "admin" || currentUserRole === "super_admin") && (
                <Link
                  href="/archive/recently-deleted"
                  className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/archive/recently-deleted" ? navActive : navSubInactive}`}
                  onClick={() => setOpen(false)}
                  data-testid="nav-archive-recently-deleted"
                >
                  <HiTrash size={14} />
                  <span>Recently Deleted</span>
                </Link>
              )}
            </>
          )}
        </>
      )}

      {/* ── Task Management group ── */}
      {can("master_list") && (
        <div role="group" aria-label="Task Management" data-testid="nav-task-management-section" className="space-y-1">
          <div className="my-2 border-t border-white/20" />
          <div className="px-3 py-1.5 flex items-center gap-2">
            <HiQueueList size={13} className="text-white/50" />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/55">Task Management</span>
          </div>
          <Link
            href="/tasks"
            className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location.startsWith("/tasks") ? navActive : navInactive}`}
            onClick={() => setOpen(false)}
            data-testid="nav-tasks"
          >
            <HiQueueList size={17} />
            <span>All Tasks / Master List</span>
          </Link>
          {can("dashboard") && <Link href="/dashboard?tab=my-tasks" onClick={() => setOpen(false)} className={`flex items-center gap-3 px-3 py-2 rounded-md ${navInactive}`}><HiUser size={17} /><span>My Tasks</span></Link>}
          {(can("meeting_tracker") || can("parking_lot")) && <Link href="/open-actions" onClick={() => setOpen(false)} className={`flex items-center gap-3 px-3 py-2 rounded-md ${location === "/open-actions" ? navActive : navInactive}`}><HiCheckCircle size={17} /><span>Open Action Items</span></Link>}
          <button
            type="button"
            onClick={() => setWorkloadTrackerOpen((value) => !value)}
            aria-expanded={workloadTrackerOpen}
            aria-controls={`workload-navigation-${mobile ? "mobile" : "desktop"}`}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location.startsWith("/workload-tracker") ? navActive : navInactive}`}
            data-testid="nav-workload-tracker"
          >
            <HiChartBarSquare size={17} />
            <span className="flex-1 text-left">Workload Tracker</span>
            <ChevronDown size={15} className={`shrink-0 transition-transform duration-200 ${workloadTrackerOpen ? "rotate-0" : "-rotate-90"}`} />
          </button>
          {workloadTrackerOpen && (
            <div id={`workload-navigation-${mobile ? "mobile" : "desktop"}`} className="space-y-1">
              {[
                { href: "/workload-tracker", label: "Workload Dashboard", icon: HiChartBarSquare },
                { href: "/workload-tracker/routine-work", label: "Routine work update", icon: HiBriefcase },
                { href: "/workload-tracker/activity-calendar", label: "Activity Calendar", icon: HiCalendarDays },
              ].map((item) => (
                <Link key={item.href} href={item.href}
                  className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === item.href ? navActive : navSubInactive}`}
                  onClick={() => setOpen(false)}>
                  <item.icon size={14} className="shrink-0" />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Meeting group ── */}
      {(can("parking_lot") || can("archive")) && (
        <div role="group" aria-label="Meeting" data-testid="nav-meeting-section" className="space-y-1">
          <div className="my-2 border-t border-white/20" />
          <div className="px-3 py-1.5 flex items-center gap-2">
            <HiCalendarDays size={13} className="text-white/50" />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/55">Meeting</span>
          </div>
          {can("parking_lot") && (
            <Link
              href="/parking-lot"
              className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location === "/parking-lot" ? navActive : navInactive}`}
              onClick={() => setOpen(false)}
              data-testid="nav-parking-lot"
            >
              <HiInbox size={17} />
              <span>Parking Lot</span>
            </Link>
          )}
          {can("archive") && (
            <Link
              href="/meeting/archive"
              className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location === "/meeting/archive" ? navActive : navInactive}`}
              onClick={() => setOpen(false)}
              data-testid="nav-meeting-archive"
            >
              <HiArchiveBox size={17} />
              <span>Meeting Archive</span>
            </Link>
          )}
        </div>
      )}

      {/* ── Organisation group ── */}
      {(can("dct") || can("org_chart")) && (
        <div role="group" aria-label="Organisation" data-testid="nav-organisation-section" className="space-y-1">
          <div className="my-2 border-t border-white/20" />
          <div className="px-3 py-1.5 flex items-center gap-2">
            <HiRectangleGroup size={13} className="text-white/50" />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/55">Organisation</span>
          </div>
          {can("dct") && (
            <Link
              href="/dct"
              className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location === "/dct" ? navActive : navInactive}`}
              onClick={() => setOpen(false)}
              data-testid="nav-dct"
            >
              <HiTableCells size={17} />
              <span>Collaboration</span>
            </Link>
          )}
          {can("org_chart") && (
            <Link
              href="/parameters/org-chart"
              className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${location === "/parameters/org-chart" ? navActive : navInactive}`}
              onClick={() => setOpen(false)}
              data-testid="nav-org-chart"
            >
              <HiRectangleGroup size={17} />
              <span>Org Chart</span>
            </Link>
          )}
        </div>
      )}

      {/* ── Parameters group ── */}
      {can("parameters") && (
        <>
          <div className="my-2 border-t border-white/20" />
          <button
            type="button"
            onClick={() => setParametersOpen((value) => !value)}
            aria-expanded={parametersOpen}
            aria-controls={`parameters-navigation-${mobile ? "mobile" : "desktop"}`}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${parametersActive ? navActive : navInactive}`}
            data-testid="nav-parameters-group"
          >
            <Settings2 size={17} />
            <span className="flex-1 text-left">Parameters</span>
            <ChevronDown size={15} className={`shrink-0 transition-transform duration-200 ${parametersOpen ? "rotate-0" : "-rotate-90"}`} />
          </button>
          {parametersOpen && (
            <div id={`parameters-navigation-${mobile ? "mobile" : "desktop"}`} className="space-y-1">
              <Link
                href="/parameters/departments"
                className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/parameters/departments" ? navActive : navSubInactive}`}
                onClick={() => setOpen(false)}
                data-testid="nav-departments"
              >
                <HiBuildingOffice2 size={14} />
                <span>Departments</span>
              </Link>
              <Link
                href="/parameters/job-role"
                className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/parameters/job-role" ? navActive : navSubInactive}`}
                onClick={() => setOpen(false)}
              >
                <HiBriefcase size={14} />
                <span>Job Role</span>
              </Link>
              <Link
                href="/parameters/management"
                className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/parameters/management" ? navActive : navSubInactive}`}
                onClick={() => setOpen(false)}
              >
                <HiRectangleGroup size={14} />
                <span>Management</span>
              </Link>
            </div>
          )}
        </>
      )}

      {/* ── Settings group ── */}
      {can("settings") && (
        <>
          <div className="my-2 border-t border-white/20" />
          <button
            type="button"
            onClick={() => setSettingsOpen((value) => !value)}
            aria-expanded={settingsOpen}
            aria-controls={`settings-navigation-${mobile ? "mobile" : "desktop"}`}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${settingsActive ? navActive : navInactive}`}
            data-testid="nav-settings-group"
          >
            <Settings2 size={17} />
            <span className="flex-1 text-left">Settings</span>
            <ChevronDown size={15} className={`shrink-0 transition-transform duration-200 ${settingsOpen ? "rotate-0" : "-rotate-90"}`} />
          </button>
          {settingsOpen && (
            <div id={`settings-navigation-${mobile ? "mobile" : "desktop"}`} className="space-y-1">
              <Link
                href="/users"
                className={`flex items-center gap-3 pl-9 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/users" ? navActive : navSubInactive}`}
                onClick={() => setOpen(false)}
                data-testid="nav-users"
              >
                <HiUsers size={14} />
                <span>Users</span>
              </Link>
              <Link
                href="/users/permissions"
                className={`flex items-center gap-3 pl-12 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/users/permissions" ? navActive : navSubInactive}`}
                onClick={() => setOpen(false)}
                data-testid="nav-users-permissions"
              >
                <HiShieldCheck size={14} />
                <span>Users Permission</span>
              </Link>
              {currentUserRole === "super_admin" && (
                <>
                  <Link
                    href="/role-access/super-admin"
                    className={`flex items-center gap-3 pl-12 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/role-access/super-admin" ? navActive : navSubInactive}`}
                    onClick={() => setOpen(false)}
                    data-testid="nav-role-super-admin"
                  >
                    <HiStar size={14} />
                    <span>Super Admin</span>
                  </Link>
                  <Link
                    href="/role-access/admin"
                    className={`flex items-center gap-3 pl-12 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/role-access/admin" ? navActive : navSubInactive}`}
                    onClick={() => setOpen(false)}
                    data-testid="nav-role-admin"
                  >
                    <HiCog6Tooth size={14} />
                    <span>Admin</span>
                  </Link>
                  <Link
                    href="/role-access/users"
                    className={`flex items-center gap-3 pl-12 pr-3 py-1.5 rounded-md transition-colors text-sm ${location === "/role-access/users" ? navActive : navSubInactive}`}
                    onClick={() => setOpen(false)}
                    data-testid="nav-role-users"
                  >
                    <HiUser size={14} />
                    <span>User</span>
                  </Link>
                </>
              )}
            </div>
          )}
        </>
      )}

    </>
  );

  return (
    <div className={`lenog-app h-[100dvh] flex bg-[#f5f7f8] dark:bg-slate-950 overflow-hidden ${collapsed ? "sidebar-collapsed" : ""}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 bg-white p-2">Skip to content</a>
      {/* Desktop Sidebar */}
      <aside aria-label="Main navigation" className="lenog-sidebar hidden md:flex flex-col shrink-0 overflow-y-auto">
        <LenogBrand />
        <nav className="flex-1 space-y-1 px-2 py-3">
          {renderNavItems({})}
        </nav>
        <div className="mt-4 border-t border-white/20 pt-4">
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-white/85 hover:bg-white/15 hover:text-white text-sm"
          >
            {isDark ? <Sun size={17} /> : <Moon size={17} />}
            <span>{isDark ? "Light mode" : "Dark mode"}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Header & Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="md:hidden shrink-0 flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-800 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-brand-600 flex items-center justify-center text-white font-bold text-sm">T</div>
            <span className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">Lenog Task MS</span>
          </div>
          <div className="flex items-center gap-1">
            <TutorialButton />
            <a
              href={LENOG_PORTAL_URL}
              className="flex items-center justify-center w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-700 transition-colors focus:outline-none"
              aria-label="Back to Lenog home"
              title="Back to Lenog home"
              data-testid="link-lenog-home-mobile"
            >
              <Home size={18} />
            </a>
            <button
              type="button"
              onClick={() => setBellOpen((v) => !v)}
              className="relative flex items-center justify-center w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-700 transition-colors focus:outline-none"
              aria-label="Notifications"
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>
            <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="-mr-2 text-slate-600 dark:text-slate-400" aria-label="Open navigation menu">
                <Menu size={24} />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[var(--lenog-sidebar-width)] p-0 border-0">
              <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
              <div className="lenog-sidebar flex flex-col h-full px-2 py-3" style={{ background: "var(--lenog-sidebar)" }}>
                <LenogBrand />
                <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                  {renderNavItems({ mobile: true })}
                </nav>
                <div className="mt-auto shrink-0 border-t border-white/20 pt-4 space-y-1">
                  <Link
                    href="/dev-login"
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 px-3 py-2 rounded-md text-white/85 hover:bg-white/15 hover:text-white text-sm transition-colors"
                    data-testid="nav-dev-login"
                  >
                    <Code2 size={17} aria-hidden="true" />
                    Developer sign in
                  </Link>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-white/85 hover:bg-white/15 hover:text-white text-sm"
                  >
                    {isDark ? <Sun size={17} /> : <Moon size={17} />}
                    <span>{isDark ? "Light mode" : "Dark mode"}</span>
                  </button>
                  <Button variant="ghost" className="w-full justify-start text-white/85 hover:bg-white/15 hover:text-white" onClick={logout}>
                    <LogOut size={18} className="mr-2" />
                    Log out
                  </Button>
                </div>
              </div>
            </SheetContent>
          </Sheet>
          </div>
        </header>
        {/* Desktop top header with user avatar dropdown */}
        <header className="lenog-topbar hidden md:flex shrink-0 items-center gap-2 px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
          <button type="button" className="lenog-icon-button" onClick={() => setCollapsed(v => !v)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed}><PanelLeft size={17} /></button>
          {/* Back to Lenog main page */}
          <a
            href={LENOG_PORTAL_URL}
            className="flex items-center gap-2 px-2 h-9 text-slate-500 dark:text-slate-400 hover:text-brand-600 text-sm"
            aria-label="Back to Lenog home"
            title="Back to Lenog home"
            data-testid="link-lenog-home"
          >
            <Home size={15} /><span>Home</span>
          </a>
          {/* Interactive tutorial: lessons on dummy data, beside Home on every page */}
          <TutorialButton />
          <div className="flex-1" />
          <button type="button" className="lenog-icon-button" aria-label="Refresh data" onClick={() => { void qc.invalidateQueries(); }}><RefreshCw size={16} /></button>
          {/* Notification bell */}
          <button
            type="button"
            onClick={() => setBellOpen((v) => !v)}
            className="relative flex items-center justify-center w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            aria-label="Notifications"
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>
          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setUserMenuOpen((v) => !v)}
              aria-label="User profile menu" aria-expanded={userMenuOpen} aria-haspopup="menu"
              className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <div className="text-left order-2">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-none">{[currentUser?.firstName || user?.firstName, currentUser?.lastName || user?.lastName].filter(Boolean).join(" ") || "User"}</p>
                <span className="inline-flex items-center justify-end gap-1 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <RoleIcon size={11} />
                  {formatRole(currentUserRole)}
                </span>
              </div>
              {currentUser?.profileImageUrl ? (
                <img src={currentUser.profileImageUrl} alt="Profile" className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 object-cover" />
              ) : (
                <div className="w-9 h-9 rounded-full bg-brand-100 dark:bg-[#0F1E17] flex items-center justify-center text-brand-700 dark:text-white font-semibold text-sm">
                  {currentUser?.firstName?.[0] || user?.firstName?.[0] || user?.email?.[0]?.toUpperCase() || '?'}
                </div>
              )}
              <ChevronDown size={14} className="order-3 text-slate-500" />
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-white dark:bg-slate-800 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 dark:border-slate-700 shadow-lg z-50 overflow-hidden">
                {/* User info header */}
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-700/50 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:bg-slate-800">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 dark:text-slate-100 truncate">{user?.firstName || 'User'}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-400 truncate mt-0.5">{user?.email}</p>
                </div>
                {/* Menu items */}
                <div className="py-1">
                  <Link
                    href="/settings/profile"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors"
                    data-testid="nav-account-details"
                  >
                    <HiUser size={15} className="text-slate-400" />
                    Account Details
                  </Link>
                  <Link
                    href="/settings/account"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:hover:bg-slate-800 transition-colors"
                    data-testid="nav-change-password"
                  >
                    <Lock size={15} className="text-slate-400" />
                    Change Password
                  </Link>
                  <div className="my-1 border-t border-slate-100 dark:border-slate-700/50 dark:border-slate-700" />
                  <Link
                    href="/dev-login"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    data-testid="nav-dev-login"
                  >
                    <Code2 size={15} className="text-slate-400" aria-hidden="true" />
                    Developer sign in
                  </Link>
                  <button
                    type="button"
                    onClick={() => { setUserMenuOpen(false); logout(); }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                    data-testid="button-logout"
                  >
                    <LogOut size={15} className="text-red-400" />
                    Log out
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>
        {/* ── Impersonation banner ── */}
        {impersonationStatus?.isImpersonating && (
          <div className="bg-purple-600 text-white px-4 py-2 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-2 text-sm font-medium">
              <UserRoundX size={16} className="shrink-0" />
              <span>
                You are impersonating <strong>{[currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(" ") || currentUser?.email || "a user"}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await fetch("/api/users/impersonation-stop", { method: "POST", credentials: "include" });
                if (res.ok) { await refetchImpersonation(); window.location.href = "/users"; }
              }}
              className="shrink-0 px-3 py-1 text-xs font-semibold rounded-md bg-white/20 hover:bg-white/30 border border-white/30 transition-colors"
            >
              Stop Impersonation
            </button>
          </div>
        )}
        <main id="main-content" className="lenog-main flex-1 overflow-auto p-4 md:p-6">
          <div className="w-full h-full">
            {children}
          </div>
        </main>

        {/* ── Access Request Popup ── */}
        <AccessRequestPopup />

        {/* ── Overdue / near due task reminder (ticket #73) ── */}
        <DueTaskPopup />

        {/* ── New version banner ── */}
        {updateAvailable && !updateDismissed && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9998] w-full max-w-md mx-auto px-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-brand-200 shadow-xl flex items-start gap-3 p-4">
              <div className="p-2 bg-brand-50 rounded-lg text-brand-600 dark:bg-[#2D4A35] dark:text-white shrink-0 mt-0.5">
                <Sparkles size={16} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Update available</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">A new version of this app has been published. Refresh to get the latest updates.</p>
                <div className="flex gap-2 mt-3">
                  <Button
                    size="sm"
                    className="bg-brand-600 hover:bg-brand-700 text-white gap-1.5 h-7 text-xs"
                    onClick={() => window.location.reload()}
                  >
                    <RefreshCw size={12} />
                    Refresh now
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 h-7 text-xs border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    onClick={logout}
                  >
                    <LogOut size={12} />
                    Log out
                  </Button>
                </div>
              </div>
              <button
                type="button"
                className="text-slate-400 hover:text-slate-600 transition-colors shrink-0"
                onClick={() => setUpdateDismissed(true)}
                aria-label="Dismiss"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {/* ── Stale session overlay ── */}
        {sessionStale && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 max-w-md w-full mx-4 overflow-hidden">
              <div className="bg-amber-50 border-b border-amber-100 px-6 py-5 flex items-center gap-3">
                <div className="p-2 bg-amber-100 rounded-xl text-amber-600 shrink-0">
                  <ShieldAlert size={22} />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Access permissions changed</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">Your session is no longer valid for the current permissions.</p>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your <span className="font-semibold text-slate-800 dark:text-slate-200">role or department access</span> has been updated by an administrator while you were logged in. To continue, please refresh the page or log out and log back in.
                </p>
                <div className="flex gap-3">
                  <Button
                    className="flex-1 bg-brand-600 hover:bg-brand-700 text-white gap-2"
                    onClick={() => window.location.reload()}
                  >
                    <RefreshCw size={15} />
                    Refresh now
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 gap-2 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    onClick={logout}
                  >
                    <LogOut size={15} />
                    Log out
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Floating notification chat-box */}
      <AnimatePresence>
        {bellOpen && (
          <NotificationChatBox
            notifications={notifications}
            unreadCount={unreadCount}
            onMarkAllRead={markAllRead}
            onClose={() => setBellOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
