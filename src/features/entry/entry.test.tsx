import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _resetDbForTests, getDb, type QueuedOp } from "@/offline/db";
import { _resetQueueForTests, listOps } from "@/offline/opQueue";
import EntryPage from "./EntryPage";
import { renderAt } from "./testUtils";
import type { Grid } from "./types";
import { useMarks } from "./useEntry";

function grid(status = "OPEN"): Grid {
  return {
    session: { id: 5, round_id: 3, venue_id: 1, venue_name: "Kadi", session_date: "2026-12-01", slot_label: "Slot 1", status: "IN_PROGRESS" },
    round: { id: 3, edition_id: 1, code: "BT", name: "Battery Test", status, rule_version: 1, data_generation: 0, calc_generation: -1 },
    tasks: [
      { id: 21, code: "M60", name: "60 Mt", measure: "TIME", unit: "SECONDS", better: "LOWER", max_attempts: 1, attempt_policy: "BEST", decimals: 2, min_valid: "0", max_valid: "600", counts_toward_rank: true, sort_order: 0, grades: [] },
      { id: 22, code: "COORD", name: "Coordination", measure: "GRADE", unit: "GRADE", better: "HIGHER", max_attempts: 1, attempt_policy: "BEST", decimals: 0, min_valid: null, max_valid: null, counts_toward_rank: false, sort_order: 1, grades: [{ grade: "E", ordinal: 1 }, { grade: "G", ordinal: 2 }, { grade: "S", ordinal: 3 }] },
    ],
    penalty_types: [{ id: 1, code: "MT", label: "Miss touch", effect: "ADD_TIME", value_unit: "SECONDS" }],
    rows: [
      { enrollment_id: 101, sr_no: 1, registration_no: "L6-0001", full_name: "Aarav Patel", gender: "M", college_name: "LDRP", category_id: 11, category_code: "MALE_KSV", category_name: "Male - KSV", enrollment_status: "ACTIVE", round_status: "ELIGIBLE", cells: [], penalties: [], remarks: [] },
      { enrollment_id: 102, sr_no: 2, registration_no: "L6-0002", full_name: "Diya Mehta", gender: "F", college_name: "LDRP", category_id: 12, category_code: "FEMALE_KSV", category_name: "Female - KSV", enrollment_status: "ACTIVE", round_status: "ELIGIBLE", cells: [{ task_id: 21, attempt_no: 1, cell_id: 900, version_no: 2, value: "7.9", grade: null, status: "OK" }], penalties: [], remarks: [] },
    ],
    permissions: { can_enter: true, can_correct: true, can_remark: true },
  };
}

async function resetDb() {
  _resetQueueForTests();
  try {
    (await getDb()).close();
  } catch {
    /* ignore */
  }
  _resetDbForTests();
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase("laksh-offline");
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
}

function renderEntry(g: Grid) {
  return renderAt("/entry/5", "/entry/:sessionId", <EntryPage />, (qc) => qc.setQueryData(["grid", 5], g));
}

beforeEach(async () => {
  await resetDb();
  useMarks.setState({ marks: {} });
  localStorage.clear();
  // keep the queue local: nothing is sent while "offline"
  Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
});
afterEach(() => {
  vi.restoreAllMocks();
  _resetQueueForTests();
});

describe("EntryPage", () => {
  it("renders the grid with participants and task columns", async () => {
    renderEntry(grid());
    const g = (await screen.findAllByRole("grid"))[0];
    expect(within(g).getByText("Aarav Patel")).toBeInTheDocument();
    expect(within(g).getByText("Diya Mehta")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /M60/ })).toBeInTheDocument();
    expect(screen.getByText("7.9")).toBeInTheDocument();
  });

  it("typing 0:07:37 + Enter queues one RESULT_SET of 7.37 expecting version 0", async () => {
    const user = userEvent.setup();
    renderEntry(grid());
    const grids = await screen.findAllByRole("grid");
    const cells = within(grids[0]).getAllByRole("gridcell");
    await user.click(cells[0]); // Aarav · M60
    await user.keyboard("0:07:37{Enter}");
    await waitFor(async () => expect(await listOps(5)).toHaveLength(1));
    const [op] = (await listOps(5)) as QueuedOp[];
    expect(op.kind).toBe("RESULT_SET");
    expect(op.value?.num).toBe("7.37");
    expect(op.expected_version_no).toBe(0);
    expect(op.target).toEqual({ task_id: 21, enrollment_id: 101, attempt_no: 1 });
  });

  it("keeps every character when keys arrive before React re-renders the cell editor (regression: '22.5' became '2.5')", async () => {
    const user = userEvent.setup();
    renderEntry(grid());
    const grids = await screen.findAllByRole("grid");
    const cells = within(grids[0]).getAllByRole("gridcell");
    await user.click(cells[0]);
    const gridEl = grids[0];
    // two keydowns dispatched in one batch: the second sees the same (stale) render as the first
    act(() => {
      gridEl.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
      gridEl.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    });
    const input = await screen.findByRole("textbox", { name: /60 Mt for Aarav Patel/ });
    expect(input).toHaveValue("22");
  });

  it("invalid input shows an error and queues nothing", async () => {
    const user = userEvent.setup();
    renderEntry(grid());
    const cells = within((await screen.findAllByRole("grid"))[0]).getAllByRole("gridcell");
    await user.click(cells[0]);
    await user.keyboard("abc{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/7\.37/);
    expect(await listOps(5)).toHaveLength(0);
  });

  it("shows both values for a conflict", async () => {
    useMarks.getState().set("r:21:102:1", {
      state: "conflict",
      mine: { num: "7.5", status: "OK", unit: "SECONDS" },
      current: { version_no: 3, value: "7.8", grade: null, status: "OK" },
      op: { value: { num: "7.5", status: "OK" }, kind: "RESULT_SET" } as QueuedOp,
      at: Date.now(),
    });
    const user = userEvent.setup();
    renderEntry(grid());
    expect(await screen.findByText("7.5")).toBeInTheDocument();
    expect(screen.getByText(/srv 7\.8/)).toBeInTheDocument();
    await user.click(screen.getByText("7.5"));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("7.5")).toBeInTheDocument();
    expect(within(dlg).getByText("7.8")).toBeInTheDocument();
    await user.click(within(dlg).getByRole("button", { name: "Keep mine" }));
    await waitFor(async () => expect(await listOps(5)).toHaveLength(1));
    expect((await listOps(5))[0].expected_version_no).toBe(3);
  });

  it("is read-only when the round is locked", async () => {
    const user = userEvent.setup();
    renderEntry(grid("LOCKED"));
    expect(await screen.findByText(/Read-only: This round is locked/)).toBeInTheDocument();
    const cells = within(screen.getAllByRole("grid")[0]).getAllByRole("gridcell");
    await user.click(cells[0]);
    await user.keyboard("8{Enter}");
    expect(await listOps(5)).toHaveLength(0);
  });

  it("asks once for a correction reason when entry is closed", async () => {
    const user = userEvent.setup();
    renderEntry(grid("ENTRY_CLOSED"));
    const cells = within((await screen.findAllByRole("grid"))[0]).getAllByRole("gridcell");
    await user.click(cells[0]);
    await user.keyboard("8{Enter}");
    const dlg = await screen.findByRole("dialog");
    await user.type(within(dlg).getByRole("textbox"), "Stopwatch misread");
    await user.click(within(dlg).getByRole("button", { name: "Save change" }));
    await waitFor(async () => expect(await listOps(5)).toHaveLength(1));
    expect((await listOps(5))[0].reason).toBe("Stopwatch misread");
  });
});
