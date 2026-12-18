import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";
import { ME_KEY, type Me } from "@/auth/session";

export const ALL_PERMS = [
  "users.manage", "admin.settings", "admin.storage", "admin.backup", "audit.read", "files.read", "files.upload", "files.delete",
  "files.purge", "rounds.manage",
];

export function makeMe(perms: string[] = ALL_PERMS): Me {
  return {
    user: { id: 1, email: "admin@test.local", full_name: "Admin", must_change_password: false },
    roles: [{ role: "SUPER_ADMIN", edition_id: null }],
    permissions: Object.fromEntries(perms.map((p) => [p, "full"])) as Me["permissions"],
    scopes: [],
    editions: [{ id: 1, name: "Laksh Season-6", season_no: 6, status: "ACTIVE" }],
    categories: [
      { id: 11, edition_id: 1, code: "MALE_KSV", name: "Male - KSV" },
      { id: 12, edition_id: 1, code: "FEMALE_KSV", name: "Female - KSV" },
    ],
  };
}

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

type Handler = (call: Call) => { status?: number; body?: unknown } | undefined;

/** Mocks global fetch; handler returns {status, body} or undefined (→ 404). Records all calls. */
export function mockApi(handler: Handler) {
  const calls: Call[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString(), "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown = undefined;
    if (typeof init?.body === "string") body = JSON.parse(init.body);
    else if (init?.body instanceof FormData) body = init.body;
    const call = { method, path: url.pathname.replace(/^\/api/, "") + url.search, body };
    calls.push(call);
    const r = handler(call) ?? { status: 404, body: { code: "NOT_FOUND", message: "not mocked " + call.path } };
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  });
  return { calls, spy };
}

export function renderPage(el: ReactNode, me: Me = makeMe()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(ME_KEY, me);
  const router = createMemoryRouter([{ path: "*", element: el }], { initialEntries: ["/"] });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
