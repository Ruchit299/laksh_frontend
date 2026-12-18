import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api, ApiError, type Paged } from "@/api/client";
import { useEditionId } from "@/auth/session";
import { Button, Card, ErrorPanel, Input, Loading, PageHeader, StatusBadge } from "@/components/ui";
import { tokenFromScan, type Enrollment } from "./api";

function useTokenLookup() {
  const nav = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const lookup = async (token: string) => {
    setBusy(true);
    setError(null);
    try {
      const e = await api.get<Enrollment>(`/enrollments/by-qr/${encodeURIComponent(token)}`);
      nav(`/participants/${e.id}`, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return { lookup, error, busy, setError };
}

function CameraScanner({ onToken, paused }: { onToken: (t: string) => void; paused: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    if (!active || paused) return;
    let controls: { stop: () => void } | null = null;
    let cancelled = false;
    (async () => {
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        controls = await reader.decodeFromVideoDevice(undefined, videoRef.current!, (result) => {
          if (!result || cancelled) return;
          const token = tokenFromScan(result.getText());
          if (token) {
            cancelled = true;
            controls?.stop();
            onTokenRef.current(token);
          } else {
            setCamError("This QR code is not a Laksh ID card.");
          }
        });
        if (cancelled) controls.stop();
      } catch (e) {
        const name = (e as Error)?.name;
        setCamError(
          name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access in the browser settings, or search below."
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "No camera found on this device. Search by registration number below."
              : "The camera could not be started. Search by registration number below.",
        );
        setActive(false);
      }
    })();
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [active, paused]);

  return (
    <div className="space-y-2">
      {active ? (
        <div className="relative mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-lg bg-black">
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline aria-label="Camera preview" />
          <div className="pointer-events-none absolute inset-8 rounded-lg border-2 border-white/80" aria-hidden />
        </div>
      ) : (
        <Button
          onClick={() => {
            setCamError(null);
            setActive(true);
          }}
        >
          Start camera
        </Button>
      )}
      {active && (
        <Button variant="secondary" size="sm" onClick={() => setActive(false)}>
          Stop camera
        </Button>
      )}
      {camError && (
        <p role="alert" className="text-sm text-amber-800">
          {camError}
        </p>
      )}
    </div>
  );
}

export default function ScanPage() {
  const { token } = useParams();
  const editionId = useEditionId();
  const nav = useNavigate();
  const { lookup, error, busy } = useTokenLookup();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Enrollment[] | null>(null);
  const [searchErr, setSearchErr] = useState<unknown>(null);

  useEffect(() => {
    if (token) void lookup(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim() || !editionId) return;
    setSearchErr(null);
    try {
      const r = await api.get<Paged<Enrollment>>("/participants", { edition_id: editionId, q: q.trim(), page_size: 20 });
      if (r.items.length === 1) nav(`/participants/${r.items[0].id}`);
      else setResults(r.items);
    } catch (err) {
      setSearchErr(err);
    }
  };

  if (token && (busy || !error)) return <Loading label="Looking up participant…" />;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeader title="QR lookup" subtitle="Scan an ID card or search by registration number." />
      {!!error && (
        <ErrorPanel error={error instanceof ApiError && error.code === "NOT_FOUND" ? new ApiError(404, "NOT_FOUND", "No participant for this QR code") : error} />
      )}
      <Card title="Scan ID card">
        <CameraScanner onToken={(t) => void lookup(t)} paused={busy} />
        {busy && <Loading label="Looking up…" />}
      </Card>
      <Card title="Search instead">
        <form onSubmit={search} className="flex gap-2">
          <Input aria-label="Registration number or name" placeholder="L6-0001 or name" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button type="submit" disabled={!editionId}>
            Search
          </Button>
        </form>
        {!!searchErr && <ErrorPanel error={searchErr} />}
        {results && (
          <ul className="mt-3 divide-y divide-slate-100">
            {results.length === 0 && <li className="py-2 text-sm text-slate-500">No participant found.</li>}
            {results.map((r) => (
              <li key={r.id}>
                <button className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:bg-slate-50" onClick={() => nav(`/participants/${r.id}`)}>
                  <span>
                    <span className="font-mono text-xs">{r.registration_no}</span> {r.full_name} · {r.college_name}
                  </span>
                  <StatusBadge status={r.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
