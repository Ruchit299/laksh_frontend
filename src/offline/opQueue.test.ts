import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _resetDbForTests, getDb } from "./db";
import { _resetQueueForTests, enqueue, flush, listOps, newOpId, type ServerOpResult } from "./opQueue";

function setOnline(v: boolean) {
  Object.defineProperty(navigator, "onLine", { value: v, configurable: true });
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

function resultOp(task: number, enr = 1, expected = 0) {
  return {
    op_id: newOpId(),
    endpoint: "session" as const,
    scope_id: 9,
    kind: "RESULT_SET" as const,
    target: { task_id: task, enrollment_id: enr, attempt_no: 1 },
    expected_version_no: expected,
    value: { num: "7.37", status: "OK", unit: "SECONDS" },
    source: "GRID" as const,
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

type Body = { batch_id: string; ops: Array<{ op_id: string; expected_version_no: number | null; target: Record<string, number> }> };
const bodies: Body[] = [];

function mockServer(answer: (op: Body["ops"][number], i: number) => ServerOpResult) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as Body;
    bodies.push(body);
    return json({ batch_id: body.batch_id, results: body.ops.map(answer) });
  });
}

beforeEach(async () => {
  bodies.length = 0;
  await resetDb();
  setOnline(true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  _resetQueueForTests();
});

describe("op queue", () => {
  it("persists the op in IndexedDB before any network call", async () => {
    setOnline(false);
    const spy = vi.spyOn(globalThis, "fetch");
    const op = await enqueue(resultOp(1));
    const stored = await listOps(9);
    expect(stored.map((o) => o.op_id)).toEqual([op.op_id]);
    await flush();
    expect(spy).not.toHaveBeenCalled();
  });

  it("keeps the same op_id when retrying after a network failure", async () => {
    setOnline(false);
    const op = await enqueue(resultOp(1));
    setOnline(true);
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await flush();
    expect((await listOps(9))[0].attempts).toBe(1);
    spy.mockImplementation(async (_u, init) => {
      const b = JSON.parse(String(init?.body)) as Body;
      bodies.push(b);
      return json({ batch_id: b.batch_id, results: b.ops.map((o) => ({ op_id: o.op_id, outcome: "APPLIED", version_no: 1 })) });
    });
    await flush();
    expect(bodies[0].ops[0].op_id).toBe(op.op_id);
    expect(await listOps(9)).toHaveLength(0);
  });

  it("sends at most 200 ops per request", async () => {
    setOnline(false);
    for (let i = 0; i < 250; i++) await enqueue(resultOp(i + 1));
    setOnline(true);
    mockServer((o) => ({ op_id: o.op_id, outcome: "APPLIED", version_no: 1 }));
    await flush();
    expect(bodies.map((b) => b.ops.length)).toEqual([200, 50]);
    expect(await listOps(9)).toHaveLength(0);
  });

  it("re-bases a dependant on the version the head created", async () => {
    setOnline(false);
    await enqueue(resultOp(1, 1, 0));
    const second = await enqueue({ ...resultOp(1, 1, 0), value: { num: "7.5", status: "OK", unit: "SECONDS" } });
    setOnline(true);
    mockServer((o) => ({ op_id: o.op_id, outcome: "APPLIED", version_no: (o.expected_version_no ?? 0) + 1 }));
    await flush();
    expect(bodies).toHaveLength(2);
    expect(bodies[0].ops).toHaveLength(1);
    expect(bodies[1].ops[0].op_id).toBe(second.op_id);
    expect(bodies[1].ops[0].expected_version_no).toBe(1);
  });

  it("holds a dependant when the head conflicts", async () => {
    setOnline(false);
    await enqueue(resultOp(1, 1, 0));
    const second = await enqueue(resultOp(1, 1, 0));
    setOnline(true);
    mockServer((o) => ({ op_id: o.op_id, outcome: "CONFLICT", code: "VERSION_CONFLICT", current: { version_no: 3 } }));
    await flush();
    expect(bodies).toHaveLength(1);
    const left = await listOps(9);
    expect(left).toHaveLength(1);
    expect(left[0].op_id).toBe(second.op_id);
    expect(left[0].state).toBe("held");
  });

  it("holds ops when the whole request is refused (e.g. round locked)", async () => {
    setOnline(false);
    await enqueue(resultOp(1));
    setOnline(true);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ code: "ROUND_LOCKED", message: "Round is locked", details: null, request_id: null }, 409));
    await flush();
    const left = await listOps(9);
    expect(left[0].state).toBe("held");
    expect(left[0].last_error).toContain("ROUND_LOCKED");
  });
});
