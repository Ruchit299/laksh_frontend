/**
 * Client-side mirror of the server's value parser, used only for instant feedback while typing.
 * The server re-validates everything. Accepted time forms (blueprint §11):
 *   7.37  |  0:07:37 (sheet style = 7.37 s)  |  0:07.37  |  1:02.5 (= 62.5 s)
 */
export const STATUS_WORDS = ["OK", "FOUL", "DNS", "DNF", "DQ"] as const;
export type StatusWord = (typeof STATUS_WORDS)[number] | "CLEARED";

export interface ParsedInput {
  ok: boolean;
  num?: string;
  grade?: string;
  status: StatusWord;
  error?: string;
}

function trimNum(s: string): string {
  if (!s.includes(".")) return s;
  return s.replace(/0+$/, "").replace(/\.$/, "");
}

export function parseTime(raw: string): string | null {
  const s = raw.replace(/ /g, " ").trim();
  let m = /^(\d+(?:\.\d{1,3})?)$/.exec(s);
  if (m) return trimNum(m[1]);
  // H:MM:SS sheet style => seconds.hundredths (0:07:37 -> 7.37)
  m = /^(\d{1,2}):(\d{1,2}):(\d{1,3})$/.exec(s);
  if (m) {
    const [, h, mm, cc] = m;
    if (Number(h) !== 0) return null;
    const secs = Number(mm);
    return trimNum(`${secs}.${cc.padStart(2, "0")}`);
  }
  // M:SS.cc  (0:07.37 -> 7.37 ; 1:02.5 -> 62.5)
  m = /^(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(s);
  if (m) {
    const [, mi, ss, frac] = m;
    if (Number(ss) >= 60) return null;
    const total = Number(mi) * 60 + Number(ss);
    return trimNum(frac ? `${total}.${frac}` : String(total));
  }
  return null;
}

export function parseInput(raw: string, measure: string, grades?: string[]): ParsedInput {
  const s = raw.replace(/ /g, " ").trim();
  if (!s) return { ok: true, status: "CLEARED" };
  const up = s.toUpperCase();
  if ((STATUS_WORDS as readonly string[]).includes(up) && up !== "OK") return { ok: true, status: up as StatusWord };
  switch (measure) {
    case "TIME": {
      const t = parseTime(s);
      if (t === null) return { ok: false, status: "OK", error: "Use 7.37, 0:07:37 or 1:02.5" };
      return { ok: true, num: t, status: "OK" };
    }
    case "COUNT": {
      if (!/^\d{1,3}$/.test(s)) return { ok: false, status: "OK", error: "Whole number 0–999" };
      return { ok: true, num: String(Number(s)), status: "OK" };
    }
    case "DISTANCE":
    case "POINTS": {
      if (!/^\d+(\.\d{1,3})?$/.test(s)) return { ok: false, status: "OK", error: "Number, up to 3 decimals" };
      if (measure === "DISTANCE" && Number(s) >= 100) return { ok: false, status: "OK", error: "0.00–99.99 m" };
      return { ok: true, num: trimNum(s), status: "OK" };
    }
    case "GRADE": {
      if (grades && !grades.includes(up)) return { ok: false, status: "OK", error: `One of ${grades.join(", ")}` };
      return { ok: true, grade: up, status: "OK" };
    }
    default:
      return { ok: false, status: "OK", error: "Unknown measure" };
  }
}
