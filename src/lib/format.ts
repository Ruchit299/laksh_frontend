import Decimal from "decimal.js";

export const UNIT_LABEL: Record<string, string> = {
  SECONDS: "s",
  REPS: "reps",
  METRES: "m",
  GRADE: "",
  POINTS: "pts",
  PERCENT: "%",
  NONE: "",
};

/** Display a decimal string from the API with its unit. Values stay strings end-to-end (no floats). */
export function fmtValue(v: string | null | undefined, unit?: string | null, decimals?: number): string {
  if (v === null || v === undefined || v === "") return "—";
  let s = v;
  if (decimals !== undefined && /^-?\d+(\.\d+)?$/.test(v)) s = new Decimal(v).toFixed(decimals);
  const u = unit ? UNIT_LABEL[unit] ?? unit.toLowerCase() : "";
  return u ? `${s} ${u}` : s;
}

/** Provisional same-unit sum shown in the grid only (official totals come from the server engine). */
export function provisionalSum(values: Array<string | null | undefined>): string | null {
  let acc = new Decimal(0);
  for (const v of values) {
    if (v === null || v === undefined || v === "") return null;
    acc = acc.plus(new Decimal(v));
  }
  return acc.toFixed(2);
}

const dtf = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const df = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });

/** API datetimes are naive UTC ISO strings. */
export function fmtDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + "Z");
  return Number.isNaN(d.getTime()) ? iso : dtf.format(d);
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00Z" : iso);
  return Number.isNaN(d.getTime()) ? iso : df.format(d);
}

export function fmtBytes(n?: number | null): string {
  if (n === null || n === undefined) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}

export function pct(r?: number | null): string {
  if (r === null || r === undefined) return "—";
  return `${(r * 100).toFixed(1)}%`;
}

export function titleCase(s?: string | null): string {
  if (!s) return "";
  return s
    .toLowerCase()
    .split(/[_\s]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
