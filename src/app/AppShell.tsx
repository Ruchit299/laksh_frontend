import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { api } from "@/api/client";
import { can, useEditionId, useEditionStore, useMe, type Me } from "@/auth/session";
import { cx } from "@/components/ui";
import { SyncBadge } from "@/offline/SyncBadge";
import { StorageDot } from "./StorageDot";
import { UpdatePrompt } from "./UpdatePrompt";

interface NavItem {
  to: string;
  label: string;
  icon: string;
  perm?: string | string[];
  mobile?: boolean;
}

export const NAV: Array<{ group: string; items: NavItem[] }> = [
  {
    group: "Event",
    items: [
      { to: "/", label: "Dashboard", icon: "▦", perm: "dashboard.read", mobile: true },
      { to: "/entry", label: "Score entry", icon: "✎", perm: ["results.enter", "sessions.read"], mobile: true },
      { to: "/leaderboard", label: "Leaderboard", icon: "★", perm: "leaderboard.read", mobile: true },
      { to: "/scan", label: "QR lookup", icon: "⌗", perm: "participants.read" },
      { to: "/participants", label: "Participants", icon: "☺", perm: "participants.read" },
    ],
  },
  {
    group: "Rounds",
    items: [
      { to: "/rounds", label: "Rounds & setup", icon: "◎", perm: ["rounds.manage", "rankings.read", "qualification.decide"] },
      { to: "/imports", label: "Excel imports", icon: "⇪", perm: ["results.import", "participants.manage"] },
      { to: "/review", label: "Penalty review", icon: "⚑", perm: "penalties.review" },
      { to: "/rankings", label: "Rankings", icon: "≡", perm: "rankings.read" },
      { to: "/reports", label: "Reports", icon: "⎙", perm: "reports.read" },
    ],
  },
  {
    group: "Setup",
    items: [
      { to: "/editions", label: "Editions & venues", icon: "⚙", perm: "edition.manage" },
      { to: "/colleges", label: "Colleges", icon: "⌂", perm: "masterdata.manage" },
      { to: "/penalties", label: "Penalty catalogue", icon: "±", perm: "rounds.manage" },
      { to: "/files", label: "Files", icon: "▤", perm: "files.read" },
      { to: "/users", label: "Users", icon: "♙", perm: "users.manage" },
      { to: "/audit", label: "Audit history", icon: "⌚", perm: "audit.read" },
      { to: "/admin", label: "Administration", icon: "⛭", perm: ["admin.settings", "admin.storage", "admin.backup"] },
    ],
  },
];

export function allowed(me: Me | null | undefined, perm?: string | string[]) {
  if (!perm) return true;
  return (Array.isArray(perm) ? perm : [perm]).some((p) => can(me, p));
}

function EditionSwitcher() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  const setEdition = useEditionStore((s) => s.setEdition);
  if (!me || me.editions.length === 0) return <span className="text-sm text-slate-500">No edition yet</span>;
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm">
      <span className="sr-only">Edition</span>
      <select
        className="h-9 w-full min-w-0 max-w-[14rem] rounded-md border border-slate-300 bg-white px-2 text-sm"
        value={editionId ?? ""}
        onChange={(e) => setEdition(Number(e.target.value))}
      >
        {me.editions.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} {e.status !== "ACTIVE" ? `(${e.status.toLowerCase()})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

function UserMenu() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  return (
    <div className="flex items-center gap-0.5 sm:gap-2">
      <span className="hidden text-sm text-slate-600 lg:inline" title={me.user.email}>
        {me.user.full_name}
      </span>
      <button
        className="rounded-md px-1.5 py-1 text-sm text-slate-600 hover:bg-slate-100 sm:px-2"
        onClick={() => nav("/change-password")}
      >
        Password
      </button>
      <button
        className="rounded-md px-1.5 py-1 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50 sm:px-2"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api.post("/auth/logout");
          } catch {
            /* already signed out */
          }
          qc.clear();
          nav("/login");
        }}
      >
        Sign out
      </button>
    </div>
  );
}

function SideNav({ me, onNavigate }: { me: Me; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="space-y-5">
      {NAV.map((g) => {
        const items = g.items.filter((i) => allowed(me, i.perm));
        if (!items.length) return null;
        return (
          <div key={g.group}>
            <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g.group}</p>
            <ul className="space-y-0.5">
              {items.map((i) => (
                <li key={i.to}>
                  <NavLink
                    to={i.to}
                    end={i.to === "/"}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cx(
                        "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm",
                        isActive ? "bg-brand-50 font-semibold text-brand-800" : "text-slate-700 hover:bg-slate-100",
                      )
                    }
                  >
                    <span aria-hidden className="w-4 text-center text-slate-500">
                      {i.icon}
                    </span>
                    {i.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children?: ReactNode }) {
  const { data: me } = useMe();
  const [menuOpen, setMenuOpen] = useState(false);
  if (!me) return null;
  const mobileItems = NAV.flatMap((g) => g.items).filter((i) => i.mobile && allowed(me, i.perm));
  return (
    <div className="flex min-h-full">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white px-2 py-4 md:block">
        <div className="mb-5 flex items-center gap-2 px-3">
          <img src="/icons/icon.svg" alt="" className="h-7 w-7" />
          <span className="font-semibold text-slate-900">Laksh Season-6</span>
        </div>
        <SideNav me={me} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur md:px-5">
          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <button className="shrink-0 rounded-md p-2 text-slate-700 hover:bg-slate-100 md:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
              ☰
            </button>
            <EditionSwitcher />
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <SyncBadge />
            <StorageDot />
            <UserMenu />
          </div>
        </header>
        <UpdatePrompt />
        <main className="flex-1 px-3 pb-24 pt-4 md:px-6 md:pb-8">{children ?? <Outlet />}</main>
        <nav aria-label="Quick" className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white md:hidden">
          {mobileItems.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.to === "/"}
              className={({ isActive }) => cx("flex flex-1 flex-col items-center py-2 text-xs", isActive ? "text-brand-800 font-semibold" : "text-slate-600")}
            >
              <span aria-hidden className="text-lg leading-none">
                {i.icon}
              </span>
              {i.label}
            </NavLink>
          ))}
          <button className="flex flex-1 flex-col items-center py-2 text-xs text-slate-600" onClick={() => setMenuOpen(true)}>
            <span aria-hidden className="text-lg leading-none">⋯</span>
            More
          </button>
        </nav>
      </div>
      {menuOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMenuOpen(false)} />
          <div className="absolute left-0 top-0 h-full w-72 overflow-y-auto bg-white p-3 shadow-xl">
            <div className="mb-4 flex items-center justify-between px-2">
              <span className="font-semibold">Menu</span>
              <button aria-label="Close menu" onClick={() => setMenuOpen(false)} className="rounded p-1 hover:bg-slate-100">
                ✕
              </button>
            </div>
            <SideNav me={me} onNavigate={() => setMenuOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
