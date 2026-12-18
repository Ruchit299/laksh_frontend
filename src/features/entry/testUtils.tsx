import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { Me } from "@/auth/session";

export const meFixture: Me = {
  user: { id: 1, email: "coach@test.local", full_name: "Coach One", must_change_password: false },
  roles: [{ role: "SUPER_ADMIN", edition_id: null }],
  permissions: { "results.enter": "full", "results.read": "full", "penalties.review": "full", "results.correct": "full", "remarks.write": "full" },
  scopes: [],
  editions: [{ id: 1, name: "Laksh Season-6", season_no: 6, status: "ACTIVE" }],
  categories: [
    { id: 11, edition_id: 1, code: "MALE_KSV", name: "Male - KSV" },
    { id: 12, edition_id: 1, code: "FEMALE_KSV", name: "Female - KSV" },
  ],
};

export function renderAt(path: string, routePath: string, element: ReactElement, seed?: (qc: QueryClient) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(["auth", "me"], meFixture);
  seed?.(qc);
  const router = createMemoryRouter([{ path: routePath, element }], { initialEntries: [path] });
  const utils = render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...utils, qc, router };
}

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
