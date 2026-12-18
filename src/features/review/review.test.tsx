import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { json, renderAt } from "@/features/entry/testUtils";
import ReviewPage, { CONFIG_INCOMPLETE_HELP, type ReviewEvent } from "./ReviewPage";

function ev(id: number, name: string): ReviewEvent {
  return {
    id, enrollment_id: 100 + id, task_id: 21, revision_no: 1, status: "PROPOSED", penalty_type_id: 1, count: 1, value_override: null,
    source: "ENTRY", source_text: "1 MISS TOUCH SR", reason: null, registration_no: `L6-000${id}`, full_name: name, category_id: 11,
    category_code: "MALE_KSV", category_name: "Male - KSV", task_code: "SR", task_name: "Shuttle Run", task_unit: "SECONDS",
    penalty_code: "MT", penalty_label: "Miss touch", effect: "ADD_TIME", value_unit: "SECONDS",
    task_values: [{ attempt_no: 1, value: "13.1", grade: null, status: "OK" }],
  };
}

let posts: Array<{ ops: Array<{ op_id: string; kind: string; reason: string | null; expected_revision_no: number }> }> = [];
let opAnswer: (o: { op_id: string }) => unknown = (o) => ({ op_id: o.op_id, outcome: "APPLIED", revision_no: 2 });

beforeEach(() => {
  posts = [];
  opAnswer = (o) => ({ op_id: o.op_id, outcome: "APPLIED", revision_no: 2 });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (init?.method === "POST" && url.includes("/review/ops")) {
      const body = JSON.parse(String(init.body));
      posts.push(body);
      return json({ batch_id: body.batch_id, results: body.ops.map(opAnswer) });
    }
    if (url.includes("/penalty-events")) return json({ items: [ev(1, "Aarav Patel"), ev(2, "Vivaan Shah")], total: 2, page: 1, page_size: 100 });
    if (url.includes("/editions/1/rounds")) return json([{ id: 7, edition_id: 1, seq: 1, code: "BT", name: "Battery Test", kind: "BATTERY", status: "ENTRY_CLOSED", rule_version: 1, data_generation: 1, calc_generation: 0 }]);
    if (url.endsWith("/api/rounds/7")) return json({ id: 7, name: "Battery Test", status: "ENTRY_CLOSED", tasks: [{ id: 21, code: "SR", name: "Shuttle Run" }] });
    return json({});
  });
});
afterEach(() => vi.restoreAllMocks());

const renderReview = () => renderAt("/rounds/7/review", "/rounds/:id/review", <ReviewPage />);

describe("ReviewPage", () => {
  it("bulk confirm posts one op per row with distinct op_ids", async () => {
    const user = userEvent.setup();
    renderReview();
    await screen.findByText("Aarav Patel");
    await user.click(screen.getByLabelText("Select all"));
    await user.click(screen.getByRole("button", { name: /Confirm selected \(2\)/ }));
    await waitFor(() => expect(posts).toHaveLength(1));
    const ops = posts[0].ops;
    expect(ops).toHaveLength(2);
    expect(new Set(ops.map((o) => o.op_id)).size).toBe(2);
    expect(ops.every((o) => o.kind === "PENALTY_CONFIRM" && o.expected_revision_no === 1)).toBe(true);
  });

  it("reject requires a reason", async () => {
    const user = userEvent.setup();
    renderReview();
    await screen.findByText("Aarav Patel");
    const row = screen.getByText("Aarav Patel").closest("tr")!;
    await user.click(within(row).getByRole("button", { name: "Reject" }));
    const dlg = await screen.findByRole("dialog");
    const apply = within(dlg).getByRole("button", { name: "Apply" });
    expect(apply).toBeDisabled();
    await user.type(within(dlg).getByRole("textbox"), "Video shows clean touch");
    expect(apply).toBeEnabled();
    await user.click(apply);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].ops[0]).toMatchObject({ kind: "PENALTY_REJECT", reason: "Video shows clean touch" });
  });

  it("explains CONFIG_INCOMPLETE rejections", async () => {
    opAnswer = (o) => ({ op_id: o.op_id, outcome: "REJECTED", code: "CONFIG_INCOMPLETE", message: "no rule" });
    const user = userEvent.setup();
    renderReview();
    await screen.findByText("Aarav Patel");
    const row = screen.getByText("Aarav Patel").closest("tr")!;
    await user.click(within(row).getByRole("button", { name: "Confirm" }));
    const alert = await screen.findByText((t) => t.includes(CONFIG_INCOMPLETE_HELP));
    expect(alert).toBeInTheDocument();
  });
});
