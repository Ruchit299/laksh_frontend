import { useEffect, useState } from "react";
import { Button } from "@/components/ui";

/** Registers the service worker (app shell cache) and offers a reload when a new version is ready. */
export function UpdatePrompt() {
  const [update, setUpdate] = useState<null | (() => void)>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator) || import.meta.env.DEV) return;
    let cancelled = false;
    import("virtual:pwa-register").then(({ registerSW }) => {
      if (cancelled) return;
      const updateSW = registerSW({
        onNeedRefresh() {
          setUpdate(() => () => updateSW(true));
        },
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!update) return null;
  return (
    <div className="no-print flex items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900">
      <span>A new version of the app is available.</span>
      <Button size="sm" onClick={update}>
        Reload
      </Button>
    </div>
  );
}
