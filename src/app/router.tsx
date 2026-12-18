import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, useLocation } from "react-router";
import { ChangePasswordPage } from "@/auth/ChangePasswordPage";
import { LoginPage } from "@/auth/LoginPage";
import { useMe } from "@/auth/session";
import { ErrorPanel, Loading } from "@/components/ui";
import { allowed, AppShell } from "./AppShell";

const P = {
  Dashboard: lazy(() => import("@/features/dashboard/DashboardPage")),
  Editions: lazy(() => import("@/features/editions/EditionsPage")),
  EditionSettings: lazy(() => import("@/features/editions/EditionSettingsPage")),
  Colleges: lazy(() => import("@/features/colleges/CollegesPage")),
  Participants: lazy(() => import("@/features/participants/ParticipantsPage")),
  ParticipantDetail: lazy(() => import("@/features/participants/ParticipantDetailPage")),
  Scan: lazy(() => import("@/features/participants/ScanPage")),
  Rounds: lazy(() => import("@/features/rounds/RoundsPage")),
  RoundSetup: lazy(() => import("@/features/rounds/RoundSetupPage")),
  Cutoffs: lazy(() => import("@/features/rounds/CutoffsPage")),
  Sessions: lazy(() => import("@/features/sessions/SessionsPage")),
  Penalties: lazy(() => import("@/features/penalties/PenaltiesPage")),
  EntryHome: lazy(() => import("@/features/entry/EntryHomePage")),
  Entry: lazy(() => import("@/features/entry/EntryPage")),
  Imports: lazy(() => import("@/features/imports/ImportsPage")),
  ImportBatch: lazy(() => import("@/features/imports/ImportBatchPage")),
  Review: lazy(() => import("@/features/review/ReviewPage")),
  Rankings: lazy(() => import("@/features/rankings/RankingsPage")),
  Leaderboard: lazy(() => import("@/features/leaderboard/LeaderboardPage")),
  Reports: lazy(() => import("@/features/reports/ReportsPage")),
  Files: lazy(() => import("@/features/files/FilesPage")),
  Audit: lazy(() => import("@/features/audit/AuditPage")),
  Users: lazy(() => import("@/features/users/UsersPage")),
  Admin: lazy(() => import("@/features/admin/AdminPage")),
};

function RequireAuth() {
  const { data: me, isLoading, error, refetch } = useMe();
  const loc = useLocation();
  if (isLoading) return <Loading label="Starting… (the server may take up to a minute to wake)" />;
  if (error) return <div className="p-6"><ErrorPanel error={error} onRetry={() => refetch()} /></div>;
  if (!me) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (me.user.must_change_password && loc.pathname !== "/change-password") return <Navigate to="/change-password" replace />;
  return (
    <AppShell>
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </AppShell>
  );
}

function Guard({ perm, children }: { perm: string | string[]; children: ReactNode }) {
  const { data: me } = useMe();
  if (!allowed(me, perm))
    return (
      <div className="mx-auto max-w-lg py-10 text-center">
        <h1 className="text-lg font-semibold">Not available for your role</h1>
        <p className="mt-1 text-sm text-slate-500">Ask a Super Admin if you need access to this page.</p>
      </div>
    );
  return <>{children}</>;
}

const g = (perm: string | string[], el: ReactNode) => <Guard perm={perm}>{el}</Guard>;

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    path: "/leaderboard/kiosk",
    element: (
      <Suspense fallback={<Loading />}>
        <P.Leaderboard kiosk />
      </Suspense>
    ),
  },
  {
    element: <RequireAuth />,
    children: [
      { path: "/", element: g("dashboard.read", <P.Dashboard />) },
      { path: "/change-password", element: <ChangePasswordPage /> },
      { path: "/editions", element: g("edition.manage", <P.Editions />) },
      { path: "/editions/:id/settings", element: g("edition.manage", <P.EditionSettings />) },
      { path: "/colleges", element: g("masterdata.manage", <P.Colleges />) },
      { path: "/participants", element: g("participants.read", <P.Participants />) },
      { path: "/participants/:id", element: g("participants.read", <P.ParticipantDetail />) },
      { path: "/scan", element: g("participants.read", <P.Scan />) },
      { path: "/q/:token", element: g("participants.read", <P.Scan />) },
      { path: "/rounds", element: g(["rounds.manage", "rankings.read", "qualification.decide"], <P.Rounds />) },
      { path: "/rounds/:id/setup", element: g("rounds.manage", <P.RoundSetup />) },
      { path: "/rounds/:id/cutoffs", element: g("qualification.decide", <P.Cutoffs />) },
      { path: "/rounds/:id/sessions", element: g(["sessions.manage", "sessions.read"], <P.Sessions />) },
      { path: "/rounds/:id/review", element: g("penalties.review", <P.Review />) },
      { path: "/rounds/:id/rankings", element: g("rankings.read", <P.Rankings />) },
      { path: "/penalties", element: g("rounds.manage", <P.Penalties />) },
      { path: "/entry", element: g(["results.enter", "sessions.read"], <P.EntryHome />) },
      { path: "/entry/:sessionId", element: g(["results.enter", "results.read"], <P.Entry />) },
      { path: "/imports", element: g(["results.import", "participants.manage"], <P.Imports />) },
      { path: "/imports/:batchId", element: g(["results.import", "participants.manage"], <P.ImportBatch />) },
      { path: "/review", element: g("penalties.review", <P.Review />) },
      { path: "/rankings", element: g("rankings.read", <P.Rankings />) },
      { path: "/leaderboard", element: g("leaderboard.read", <P.Leaderboard />) },
      { path: "/reports", element: g("reports.read", <P.Reports />) },
      { path: "/files", element: g("files.read", <P.Files />) },
      { path: "/audit", element: g("audit.read", <P.Audit />) },
      { path: "/users", element: g("users.manage", <P.Users />) },
      { path: "/admin", element: g(["admin.settings", "admin.storage", "admin.backup"], <P.Admin />) },
      { path: "*", element: <div className="py-10 text-center text-slate-600">Page not found.</div> },
    ],
  },
]);
