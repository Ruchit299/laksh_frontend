import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";
import type { Me } from "@/auth/session";
import { Toaster } from "@/components/overlays";

export const meFixture: Me = {
  user: { id: 1, email: "admin@test.local", full_name: "Admin", must_change_password: false },
  roles: [{ role: "SUPER_ADMIN", edition_id: null }],
  permissions: Object.fromEntries(
    [
      "edition.manage", "masterdata.manage", "participants.manage", "participants.contact", "participants.read",
      "rounds.reopen", "results.read", "users.manage",
    ].map((p) => [p, "full" as const]),
  ),
  scopes: [],
  editions: [{ id: 6, name: "Laksh Season-6", season_no: 6, status: "ACTIVE" }],
  categories: [
    { id: 11, edition_id: 6, code: "MALE_KSV", name: "Male - KSV" },
    { id: 12, edition_id: 6, code: "FEMALE_KSV", name: "Female - KSV" },
  ],
};

export type Handler = (req: { method: string; url: URL; body: unknown }) => { status?: number; json: unknown } | undefined;

/** Mocks global fetch with a list of handlers; unmatched requests return 404 JSON. Returns the call log. */
export function mockApi(handlers: Handler[]) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    calls.push({ method, path: url.pathname + url.search, body });
    for (const h of handlers) {
      const r = h({ method, url, body });
      if (r) return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ code: "NOT_FOUND", message: `unmocked ${method} ${url.pathname}` }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  });
  return calls;
}

export const route = (method: string, path: string | RegExp, json: unknown, status = 200): Handler => ({ method: m, url }) =>
  m === method && (typeof path === "string" ? url.pathname === path : path.test(url.pathname)) ? { status, json } : undefined;

export function renderRoutes(routes: Array<{ path: string; element: ReactElement }>, initial: string, me: Me = meFixture) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(["auth", "me"], me);
  const router = createMemoryRouter(routes, { initialEntries: [initial] });
  const utils = render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );
  return { ...utils, router, qc };
}

export const paged = <T,>(items: T[]) => ({ items, total: items.length, page: 1, page_size: 50 });
