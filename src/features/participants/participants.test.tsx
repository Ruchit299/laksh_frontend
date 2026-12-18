import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditionStore } from "@/auth/session";
import { tokenFromScan, type Enrollment } from "./api";
import ParticipantDetailPage from "./ParticipantDetailPage";
import ParticipantsPage from "./ParticipantsPage";
import ScanPage from "./ScanPage";
import { mockApi, paged, renderRoutes, route } from "./testUtils";

const enrollment: Enrollment = {
  id: 101, enrollment_id: 101, participant_id: 501, edition_id: 6, full_name: "Aarav Patel", gender: "M", dob: null,
  college_id: 3, college_name: "LDRP Institute", university_name: "KSV", is_ksv: true, category_id: 11,
  category_code: "MALE_KSV", category_name: "Male - KSV", registration_no: "L6-0001", qr_token: "abcdefghijklmnopqrstuv",
  status: "ACTIVE", status_reason: null, row_version: 1, participant_row_version: 1, created_at: "2026-11-01T10:00:00",
  phone: "99999", email: "a@x.org",
};
const college = { id: 3, university_id: 1, university_name: "KSV", is_ksv: true, name: "LDRP Institute", short_code: null, row_version: 1, aliases: [] };

beforeEach(() => useEditionStore.setState({ editionId: 6 }));
afterEach(() => vi.restoreAllMocks());

describe("ParticipantsPage", () => {
  it("renders the list from the API with contact columns", async () => {
    mockApi([route("GET", "/api/participants", paged([enrollment])), route("GET", "/api/colleges", paged([college]))]);
    renderRoutes([{ path: "/participants", element: <ParticipantsPage /> }], "/participants");
    expect(await screen.findByText("Aarav Patel")).toBeInTheDocument();
    expect(screen.getByText("L6-0001")).toBeInTheDocument();
    expect(screen.getByText("99999")).toBeInTheDocument();
  });

  it("shows validation errors on an empty registration form", async () => {
    const calls = mockApi([route("GET", "/api/participants", paged([])), route("GET", "/api/colleges", paged([college]))]);
    renderRoutes([{ path: "/participants", element: <ParticipantsPage /> }], "/participants");
    await userEvent.click(await screen.findByRole("button", { name: "Register participant" }));
    await userEvent.click(screen.getByRole("button", { name: "Register" }));
    expect(await screen.findByText("At least 2 characters")).toBeInTheDocument();
    expect(screen.getByText("Choose a college")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("asks for confirmation on a duplicate and resubmits with confirm_duplicate", async () => {
    const calls = mockApi([
      ({ method, url, body }) =>
        method === "POST" && url.pathname === "/api/participants"
          ? (body as { confirm_duplicate: boolean }).confirm_duplicate
            ? { status: 201, json: { ...enrollment, id: 102, registration_no: "L6-0002" } }
            : { status: 409, json: { code: "DUPLICATE_PARTICIPANT", message: "dup", details: { existing_enrollment_ids: [101] } } }
          : undefined,
      route("GET", "/api/participants/101", enrollment),
      route("GET", "/api/participants", paged([])),
      route("GET", "/api/colleges", paged([college])),
    ]);
    renderRoutes(
      [
        { path: "/participants", element: <ParticipantsPage /> },
        { path: "/participants/:id", element: <div>detail page</div> },
      ],
      "/participants",
    );
    await userEvent.click(await screen.findByRole("button", { name: "Register participant" }));
    await userEvent.type(screen.getByLabelText(/Full name/), "Aarav Patel");
    await userEvent.selectOptions(screen.getByLabelText(/Gender/), "M");
    await screen.findByRole("option", { name: /LDRP Institute/ });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "College" }), "3");
    await userEvent.click(screen.getByRole("button", { name: "Register" }));
    expect(await screen.findByText(/already registered/)).toBeInTheDocument();
    expect(await screen.findByText(/L6-0001 · Aarav Patel/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Register as a different person" }));
    expect(await screen.findByText("detail page")).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts).toHaveLength(2);
    expect((posts[1].body as { confirm_duplicate: boolean }).confirm_duplicate).toBe(true);
  });
});

describe("ParticipantDetailPage", () => {
  it("requires a reason before withdrawing", async () => {
    const calls = mockApi([
      route("POST", "/api/enrollments/101/withdraw", { ...enrollment, status: "WITHDRAWN", locked_rounds_unchanged: [] }),
      route("GET", "/api/participants/101/history", {
        participant: enrollment,
        detail: true,
        rounds: [
          {
            round_id: 1, round_code: "BT", round_name: "Battery Test", round_seq: 1, round_status: "OPEN", participant_status: "ELIGIBLE",
            source: "SEED", session: null, calc: null, rank: null, decisions: [],
            results: [
              {
                cell_id: 9, task_id: 1, task_code: "M60", task_name: "60 Mt", unit: "SECONDS", attempt_no: 1, current_version_no: 2,
                current: { id: 2, version_no: 2, value_num: "7.41", value_grade: null, unit: "SECONDS", status: "OK", change_kind: "CORRECTION", reason: "typo", source: "GRID", import_batch_id: null, actor_id: 1, created_at: "2026-11-01T10:00:00" },
                versions: [
                  { id: 1, version_no: 1, value_num: "7.37", value_grade: null, unit: "SECONDS", status: "OK", change_kind: "ENTRY", reason: null, source: "GRID", import_batch_id: null, actor_id: 1, created_at: "2026-11-01T09:00:00" },
                  { id: 2, version_no: 2, value_num: "7.41", value_grade: null, unit: "SECONDS", status: "OK", change_kind: "CORRECTION", reason: "typo", source: "GRID", import_batch_id: null, actor_id: 1, created_at: "2026-11-01T10:00:00" },
                ],
              },
            ],
            penalties: [], remarks: [],
          },
        ],
      }),
      route("GET", "/api/participants/101", enrollment),
    ]);
    renderRoutes([{ path: "/participants/:id", element: <ParticipantDetailPage /> }], "/participants/101");
    expect(await screen.findByText("60 Mt")).toBeInTheDocument();
    expect(screen.getByText("7.41 s")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    const confirm = await screen.findByRole("button", { name: "Withdraw", hidden: false });
    const dialogButtons = screen.getAllByRole("button", { name: "Withdraw" });
    const dialogConfirm = dialogButtons[dialogButtons.length - 1];
    expect(dialogConfirm).toBeDisabled();
    void confirm;
    await userEvent.type(screen.getByLabelText(/Reason/), "Injured");
    expect(dialogConfirm).toBeEnabled();
    await userEvent.click(dialogConfirm);
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/api/enrollments/101/withdraw")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ reason: "Injured" });
  });
});

describe("ScanPage", () => {
  it("looks up a token from the URL and navigates to the participant", async () => {
    const calls = mockApi([route("GET", "/api/enrollments/by-qr/abcdefghijklmnopqrstuv", enrollment)]);
    renderRoutes(
      [
        { path: "/q/:token", element: <ScanPage /> },
        { path: "/participants/:id", element: <div>detail 101</div> },
      ],
      "/q/abcdefghijklmnopqrstuv",
    );
    expect(await screen.findByText("detail 101")).toBeInTheDocument();
    expect(calls[0].path).toBe("/api/enrollments/by-qr/abcdefghijklmnopqrstuv");
  });

  it("shows an error for an unknown token", async () => {
    mockApi([route("GET", /\/api\/enrollments\/by-qr\//, { code: "NOT_FOUND", message: "nope" }, 404)]);
    renderRoutes([{ path: "/q/:token", element: <ScanPage /> }], "/q/zzzzzzzzzzzzzzzzzzzzzz");
    expect(await screen.findByText("No participant for this QR code")).toBeInTheDocument();
  });

  it("extracts tokens from scanned text", () => {
    expect(tokenFromScan("https://laksh.example/q/abcdefghijklmnopqrstuv")).toBe("abcdefghijklmnopqrstuv");
    expect(tokenFromScan("abcdefghijklmnopqrstuv")).toBe("abcdefghijklmnopqrstuv");
    expect(tokenFromScan("hello world")).toBeNull();
  });
});
