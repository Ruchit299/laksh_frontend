import { useEffect } from "react";
import { cx } from "@/components/ui";
import { flush, startSync, useSyncStore } from "./opQueue";

/** Top-bar indicator: online/offline + "N changes waiting to sync" (blueprint §3 layout). */
export function SyncBadge() {
  const { pending, held, syncing, online, lastError } = useSyncStore();
  useEffect(() => startSync(), []);
  const tone = !online ? "bg-slate-700 text-white" : held ? "bg-amber-100 text-amber-900" : pending ? "bg-blue-100 text-blue-900" : "bg-emerald-100 text-emerald-900";
  const label = !online
    ? `Offline${pending ? ` · ${pending} waiting` : ""}`
    : held
      ? `${held} need attention`
      : pending
        ? `${syncing ? "Syncing" : "Waiting"} · ${pending}`
        : "Synced";
  return (
    <button
      type="button"
      onClick={() => void flush()}
      title={lastError ?? (pending ? "Changes are saved on this device and will be sent automatically" : "All changes saved on the server")}
      className={cx("rounded-full px-2.5 py-1 text-xs font-medium", tone)}
      aria-live="polite"
    >
      {label}
    </button>
  );
}
