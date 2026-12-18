import { useState } from "react";
import { Button, cx } from "@/components/ui";
import type { QueuedOp } from "@/offline/db";
import { discardOp, flush, rebaseHeld } from "@/offline/opQueue";
import { findCell, type Grid } from "./types";

/** Collapsible list of this session's changes still on the device (queued or held). */
export function PendingPanel({ grid, ops, onChanged }: { grid: Grid; ops: QueuedOp[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  if (!ops.length) return null;
  const held = ops.filter((o) => o.state === "held");
  const names = new Map(grid.rows.map((r) => [r.enrollment_id, r]));
  const tasks = new Map(grid.tasks.map((t) => [t.id, t]));
  const describe = (o: QueuedOp) => {
    const r = o.target.enrollment_id ? names.get(o.target.enrollment_id) : undefined;
    const t = o.target.task_id ? tasks.get(o.target.task_id) : undefined;
    const v = o.value ? (o.value.status !== "OK" ? o.value.status : (o.value.grade ?? o.value.num)) : o.kind === "RESULT_CLEAR" ? "clear" : "";
    return `${o.kind.replace(/_/g, " ").toLowerCase()} ${r ? `· ${r.full_name}` : ""} ${t ? `· ${t.code}${o.target.attempt_no && t.max_attempts > 1 ? ` #${o.target.attempt_no}` : ""}` : ""} ${v ? `→ ${v}` : ""}`;
  };
  return (
    <div className={cx("rounded-lg border", held.length ? "border-amber-300 bg-amber-50" : "border-blue-200 bg-blue-50")}>
      <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>
          Waiting to sync: {ops.length - held.length}
          {held.length ? ` · ${held.length} need attention` : ""}
        </span>
        <span aria-hidden>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="border-t border-inherit px-3 py-2">
          <div className="mb-2 flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => void flush().then(onChanged)}>
              Sync now
            </Button>
          </div>
          <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
            {ops.map((o) => (
              <li key={o.op_id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-white/70 px-2 py-1">
                <span className="min-w-0 flex-1 truncate">{describe(o)}</span>
                {o.state === "held" ? (
                  <span className="flex items-center gap-1">
                    <span className="text-amber-800" title={o.last_error ?? ""}>
                      held{o.last_error ? `: ${o.last_error}` : ""}
                    </span>
                    {o.kind.startsWith("RESULT") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const r = names.get(o.target.enrollment_id as number);
                          const c = r ? findCell(r, o.target.task_id as number, (o.target.attempt_no as number) ?? 1) : undefined;
                          await rebaseHeld(o.op_id, { version_no: c?.version_no ?? 0 });
                          onChanged();
                        }}
                      >
                        Keep mine
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await discardOp(o.op_id);
                        onChanged();
                      }}
                    >
                      Discard
                    </Button>
                  </span>
                ) : (
                  <span className="text-blue-800">{o.attempts ? `retrying (${o.attempts})` : "queued"}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
