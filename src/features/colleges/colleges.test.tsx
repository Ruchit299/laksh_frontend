import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { meFixture, mockApi, paged, renderRoutes, route } from "@/features/participants/testUtils";
import CollegesPage from "./CollegesPage";

const unis = [
  { id: 1, name: "Kadi Sarva Vishwavidyalaya", short_code: "KSV", is_ksv: true, row_version: 1 },
  { id: 2, name: "Gujarat University", short_code: null, is_ksv: false, row_version: 1 },
];
const colleges = [
  { id: 3, university_id: 1, university_name: "Kadi Sarva Vishwavidyalaya", is_ksv: true, name: "LDRP Institute", short_code: null, row_version: 1, aliases: [{ id: 9, alias: "LDRP" }] },
];

afterEach(() => vi.restoreAllMocks());

describe("CollegesPage", () => {
  it("lists universities, colleges and aliases; adds an alias", async () => {
    const calls = mockApi([
      route("GET", "/api/universities", paged(unis)),
      route("GET", "/api/colleges", paged(colleges)),
      route("POST", "/api/colleges/3/aliases", colleges[0], 201),
    ]);
    renderRoutes([{ path: "/colleges", element: <CollegesPage /> }], "/colleges");
    expect(await screen.findByText("LDRP Institute")).toBeInTheDocument();
    expect(screen.getByText("LDRP")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("New alias for LDRP Institute"), "L.D.R.P.{Enter}");
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/api/colleges/3/aliases")).toBe(true));
  });

  it("warns that changing the KSV flag moves nobody", async () => {
    mockApi([route("GET", "/api/universities", paged(unis)), route("GET", "/api/colleges", paged(colleges))]);
    renderRoutes([{ path: "/colleges", element: <CollegesPage /> }], "/colleges");
    await screen.findByRole("cell", { name: "Gujarat University" });
    await userEvent.click(screen.getAllByRole("button", { name: "Edit" })[1]);
    await userEvent.click(screen.getByLabelText(/KSV university/));
    expect(await screen.findByText(/does not move anyone/)).toBeInTheDocument();
  });

  it("recategorise needs a reason and is hidden without rounds.reopen", async () => {
    mockApi([
      route("GET", "/api/universities", paged(unis)),
      route("GET", "/api/colleges", paged(colleges)),
      route("POST", "/api/colleges/3/recategorise", { moved: 2, changes: [], locked_rounds_not_changed: [] }),
    ]);
    renderRoutes([{ path: "/colleges", element: <CollegesPage /> }], "/colleges");
    await userEvent.click(await screen.findByRole("button", { name: "Recategorise" }));
    const btns = await screen.findAllByRole("button", { name: "Recategorise" });
    expect(btns[btns.length - 1]).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Reason/), "University joined KSV");
    await userEvent.click(btns[btns.length - 1]);
    expect(await screen.findByText(/2 participant\(s\) moved to their new category/)).toBeInTheDocument();
  });

  it("hides recategorise without rounds.reopen", async () => {
    mockApi([route("GET", "/api/universities", paged(unis)), route("GET", "/api/colleges", paged(colleges))]);
    const { rounds_reopen: _r, ...rest } = { ...meFixture.permissions, rounds_reopen: undefined };
    void _r;
    const perms = { ...rest };
    delete (perms as Record<string, unknown>)["rounds.reopen"];
    renderRoutes([{ path: "/colleges", element: <CollegesPage /> }], "/colleges", { ...meFixture, permissions: perms as typeof meFixture.permissions });
    await screen.findByText("LDRP Institute");
    expect(screen.queryByRole("button", { name: "Recategorise" })).not.toBeInTheDocument();
  });
});
