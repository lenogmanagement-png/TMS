import { useEffect, useRef } from "react";
import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGuard, RoleGuard, AccessGuard } from "@/components/auth-guard";
import { AppLayout } from "@/components/layout/AppLayout";
import { useToast } from "@/hooks/use-toast";
import { rehydratePendingKeys } from "@/lib/strategic-storage";
import { TutorialProvider } from "@workspace/tms-tutorial";

import LandingPage from "@/pages/LandingPage";
import ResetPasswordPage from "@/pages/ResetPasswordPage";
import DevLoginPage from "@/pages/DevLoginPage";
import Dashboard from "@/pages/Dashboard";
import OpenActions from "@/pages/OpenActions";
import TaskList from "@/pages/TaskList";
import TaskDetail from "@/pages/TaskDetail";
import WorkloadTracker from "@/pages/WorkloadTracker";
import ParkingLot from "@/pages/ParkingLot";
import Department from "@/pages/Department";
import UsersPage from "@/pages/Users";
import UsersPermission from "@/pages/UsersPermission";
import ArchivePage from "@/pages/Archive";
import MeetingArchive from "@/pages/MeetingArchive";
import ArchiveMasterList from "@/pages/ArchiveMasterList";
import RecentlyDeleted from "@/pages/RecentlyDeleted";
import RoleAccess from "@/pages/RoleAccess";
import RoleSuperAdmin from "@/pages/RoleSuperAdmin";
import RoleAdmin from "@/pages/RoleAdmin";
import RoleUsers from "@/pages/RoleUsers";
import AccountSettings from "@/pages/AccountSettings";
import AccountProfile from "@/pages/AccountProfile";
import StrategicManagement from "@/pages/StrategicManagement";
import DCT from "@/pages/DCT";
import OrgChart from "@/pages/OrgChart";
import JobRole from "@/pages/JobRole";
import ParametersManagement from "@/pages/ParametersManagement";
import ArchiveManagementAttendancePL from "@/pages/ArchiveManagementAttendancePL";
import MeetingTracker from "@/pages/MeetingTracker";
import CalendarTestFixture from "@/pages/CalendarTestFixture";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

/** Module-level flag so the deduplication guard survives navigation (re-mounts). */
let sessionWarned = false;
/** Same pattern for network/offline errors — reset on page reload, not per-save. */
let networkErrorWarned = false;

/** Global listener: shows a persistent toast whenever any saveStrategicData call
 *  is rejected with 401 (session expired), regardless of which page is active. */
function SessionGuard() {
  const { toast } = useToast();
  useEffect(() => {
    function onSaveUnauthorised() {
      if (sessionWarned) return;
      sessionWarned = true;
      toast({
        title: "Session expired — changes not saved",
        description: "Please refresh the page and log in again to continue saving.",
        variant: "destructive",
        duration: 0, // keep visible until dismissed
      });
    }
    window.addEventListener("strategic_save_unauthorised", onSaveUnauthorised);
    return () => window.removeEventListener("strategic_save_unauthorised", onSaveUnauthorised);
  }, [toast]);
  return null;
}

/** Global listener: shows a toast whenever saveStrategicData fails due to a
 *  network error (offline, server unreachable, fetch rejected), and dismisses
 *  it automatically once the retry on reconnect succeeds.
 *
 *  Must be rendered inside WouterRouter so useLocation is available.
 *  The guard resets on every navigation so that a save failure on a new page
 *  always produces a visible warning — the module-level flag only deduplicates
 *  within a single page visit. */
function NetworkErrorGuard() {
  const { toast, dismiss } = useToast();
  // Store the toast id in a ref so the retry-success handler can dismiss it.
  const toastIdRef = useRef<string | undefined>(undefined);
  const [location] = useLocation();

  // Reset the deduplication flag whenever the user navigates to a new route.
  // This ensures a save failure on any subsequent page still shows a warning
  // rather than being silently swallowed by the stale flag.
  useEffect(() => {
    networkErrorWarned = false;
  }, [location]);

  useEffect(() => {
    function onNetworkError() {
      if (networkErrorWarned) return;
      networkErrorWarned = true;
      const { id } = toast({
        title: "Could not save — check your connection",
        description: "Your changes are stored locally and will sync when the server is reachable.",
        variant: "destructive",
        duration: 0, // keep visible until dismissed
      });
      toastIdRef.current = id;
    }

    function onRetrySuccess() {
      networkErrorWarned = false;
      if (toastIdRef.current) {
        dismiss(toastIdRef.current);
        toastIdRef.current = undefined;
      }
      toast({
        title: "Changes saved",
        description: "Your locally-stored changes have been synced to the server.",
        duration: 4000,
      });
    }

    window.addEventListener("strategic_save_network_error", onNetworkError);
    window.addEventListener("strategic_save_retry_success", onRetrySuccess);
    return () => {
      window.removeEventListener("strategic_save_network_error", onNetworkError);
      window.removeEventListener("strategic_save_retry_success", onRetrySuccess);
    };
  }, [toast, dismiss]);
  return null;
}

function Redirect({ to }: { to: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => { setLocation(to); }, [to, setLocation]);
  return null;
}

function ProtectedRoute({
  component: Component,
  section,
}: {
  component: React.ComponentType;
  section?: string;
}) {
  const content = section ? (
    <AccessGuard section={section}>
      <Component />
    </AccessGuard>
  ) : (
    <Component />
  );

  return (
    <AuthGuard>
      <AppLayout>{content}</AppLayout>
    </AuthGuard>
  );
}

function PrivilegedRoute({
  component: Component,
  section,
}: {
  component: React.ComponentType;
  section?: string;
}) {
  const content = section ? (
    <AccessGuard section={section}>
      <Component />
    </AccessGuard>
  ) : (
    <Component />
  );

  return (
    <AuthGuard>
      <AppLayout>
        <RoleGuard>{content}</RoleGuard>
      </AppLayout>
    </AuthGuard>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={LandingPage} />
      <Route path="/reset-password" component={ResetPasswordPage} />
      <Route path="/dev-login" component={DevLoginPage} />
      <Route path="/dashboard">
        {() => <ProtectedRoute component={Dashboard} section="dashboard" />}
      </Route>
      <Route path="/open-actions">
        {() => <ProtectedRoute component={OpenActions} section="master_list" />}
      </Route>
      <Route path="/tasks">
        {() => <ProtectedRoute component={TaskList} section="master_list" />}
      </Route>
      <Route path="/tasks/:id">
        {() => <ProtectedRoute component={TaskDetail} section="master_list" />}
      </Route>
      <Route path="/workload-tracker">
        {() => <ProtectedRoute component={WorkloadTracker} section="master_list" />}
      </Route>
      <Route path="/workload-tracker/routine-work">
        {() => <ProtectedRoute component={WorkloadTracker} section="master_list" />}
      </Route>
      <Route path="/workload-tracker/activity-calendar">
        {() => <ProtectedRoute component={WorkloadTracker} section="master_list" />}
      </Route>
      <Route path="/parking-lot">
        {() => <ProtectedRoute component={ParkingLot} section="parking_lot" />}
      </Route>
      <Route path="/strategic-management">
        {() => <Redirect to="/strategic-goal-tracker" />}
      </Route>
      <Route path="/strategic-goal-tracker">
        {() => <ProtectedRoute component={StrategicManagement} section="management" />}
      </Route>
      <Route path="/strategic-goal-tracker/dso">
        {() => <ProtectedRoute component={StrategicManagement} section="management" />}
      </Route>
      <Route path="/strategic-goal-tracker/okr">
        {() => <ProtectedRoute component={StrategicManagement} section="management" />}
      </Route>
      <Route path="/strategic-goal-tracker/action-plan">
        {() => <ProtectedRoute component={StrategicManagement} section="management" />}
      </Route>
      <Route path="/meeting-tracker">
        {() => <ProtectedRoute component={MeetingTracker} section="meeting_tracker" />}
      </Route>
      <Route path="/dso">{() => <Redirect to="/strategic-goal-tracker/dso" />}</Route>
      <Route path="/strategic-goal">{() => <Redirect to="/strategic-goal-tracker" />}</Route>
      <Route path="/dct">
        {() => <ProtectedRoute component={DCT} section="management" />}
      </Route>
      <Route path="/parameters/departments">
        {() => <ProtectedRoute component={Department} section="parameters" />}
      </Route>
      <Route path="/parameters/org-chart">
        {() => <ProtectedRoute component={OrgChart} section="parameters" />}
      </Route>
      <Route path="/parameters/job-role">
        {() => <ProtectedRoute component={JobRole} section="parameters" />}
      </Route>
      <Route path="/parameters/management">
        {() => <ProtectedRoute component={ParametersManagement} section="parameters" />}
      </Route>
      <Route path="/archive/management/attendance-pl">
        {() => <ProtectedRoute component={ArchiveManagementAttendancePL} section="archive" />}
      </Route>
      <Route path="/users">
        {() => <PrivilegedRoute component={UsersPage} section="settings" />}
      </Route>
      <Route path="/users/permissions">
        {() => <PrivilegedRoute component={UsersPermission} section="settings" />}
      </Route>
      <Route path="/archive">
        {() => <ProtectedRoute component={ArchivePage} section="archive" />}
      </Route>
      <Route path="/archive/attendance">
        {() => <Redirect to="/meeting/archive" />}
      </Route>
      <Route path="/archive/parking-lot">
        {() => <Redirect to="/meeting/archive" />}
      </Route>
      <Route path="/meeting/archive">
        {() => <ProtectedRoute component={MeetingArchive} section="archive" />}
      </Route>
      <Route path="/archive/master-list">
        {() => <ProtectedRoute component={ArchiveMasterList} section="archive" />}
      </Route>
      <Route path="/archive/recently-deleted">
        {() => <ProtectedRoute component={RecentlyDeleted} section="archive" />}
      </Route>
      <Route path="/role-access">
        {() => <PrivilegedRoute component={RoleAccess} section="settings" />}
      </Route>
      <Route path="/role-access/super-admin">
        {() => <PrivilegedRoute component={RoleSuperAdmin} section="settings" />}
      </Route>
      <Route path="/role-access/admin">
        {() => <PrivilegedRoute component={RoleAdmin} section="settings" />}
      </Route>
      <Route path="/role-access/users">
        {() => <PrivilegedRoute component={RoleUsers} section="settings" />}
      </Route>
      <Route path="/settings/profile">
        {() => <ProtectedRoute component={AccountProfile} />}
      </Route>
      <Route path="/settings/account">
        {() => <ProtectedRoute component={AccountSettings} />}
      </Route>
      {/* Test-only fixture – no auth required */}
      <Route path="/test/calendar" component={CalendarTestFixture} />
      <Route component={NotFound} />
    </Switch>
  );
}

/** Runs once at app startup: re-queues any saves that were pending when the
 *  tab was last closed offline, then retries immediately (or waits for the
 *  online event if still offline). */
function StartupRetryGuard() {
  useEffect(() => {
    rehydratePendingKeys();
  }, []);
  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <StartupRetryGuard />
        <SessionGuard />
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          {/* NetworkErrorGuard must live inside WouterRouter so it can call
              useLocation() to reset the deduplication flag on each navigation. */}
          <NetworkErrorGuard />
          {/* The tutorial runs lessons on dummy data; it remounts the screens on start and exit. */}
          <TutorialProvider useLocation={useLocation} queryClient={queryClient}>
            <Router />
          </TutorialProvider>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
