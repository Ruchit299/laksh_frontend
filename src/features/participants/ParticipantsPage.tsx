import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { downloadFile, errorMessage } from "@/api/client";
import { can, useCategories, useEditionId, useMe } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { toast } from "@/components/overlays";
import { Button, EmptyState, Input, PageHeader, Pagination, Select, StatusBadge } from "@/components/ui";
import { useColleges } from "@/features/colleges/api";
import { useParticipants, type Enrollment } from "./api";
import { ParticipantDialog } from "./ParticipantForm";

const STATUSES = ["REGISTERED", "ACTIVE", "WITHDRAWN", "DISQUALIFIED"];
const PAGE_SIZE = 50;

export default function ParticipantsPage() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  const categories = useCategories(editionId);
  const colleges = useColleges(undefined, null, 500);
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [category, setCategory] = useState<number | undefined>();
  const [college, setCollege] = useState<number | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const [registering, setRegistering] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDq(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const list = useParticipants(editionId, { q: dq || undefined, category, college, status, page, page_size: PAGE_SIZE });
  const showContact = can(me, "participants.contact");
  const canManage = can(me, "participants.manage");

  if (!editionId) return <EmptyState title="No edition selected">Create or choose an edition first.</EmptyState>;

  const cols: Col<Enrollment>[] = [
    { accessorKey: "registration_no", header: "Reg. no", cell: (c) => <span className="font-mono text-xs">{c.getValue() as string}</span> },
    { accessorKey: "full_name", header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.full_name}</span> },
    { accessorKey: "gender", header: "Gender", cell: (c) => (c.getValue() === "M" ? "Male" : "Female") },
    { accessorKey: "college_name", header: "College" },
    { accessorKey: "category_name", header: "Category" },
    { accessorKey: "status", header: "Status", cell: (c) => <StatusBadge status={c.getValue() as string} /> },
    ...(showContact
      ? ([
          { accessorKey: "phone", header: "Phone", cell: (c) => (c.getValue() as string) || "—" },
          { accessorKey: "email", header: "Email", cell: (c) => (c.getValue() as string) || "—" },
        ] as Col<Enrollment>[])
      : []),
  ];

  const downloadCards = async () => {
    setDownloading(true);
    try {
      await downloadFile(`/editions/${editionId}/id-cards.pdf`, { category, college }, "id-cards.pdf");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Participants"
        subtitle={list.data ? `${list.data.total} matching` : undefined}
        actions={
          canManage && (
            <>
              <Link to="/imports" className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50">
                Import from Excel
              </Link>
              <Button variant="secondary" loading={downloading} onClick={downloadCards} title="ID cards for the current category/college filter">
                ID cards (PDF)
              </Button>
              <Button onClick={() => setRegistering(true)}>Register participant</Button>
            </>
          )
        }
      />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Input aria-label="Search participants" placeholder="Search name or registration no…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select
          aria-label="Category"
          value={category ?? ""}
          onChange={(e) => {
            setCategory(e.target.value ? Number(e.target.value) : undefined);
            setPage(1);
          }}
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="College"
          value={college ?? ""}
          onChange={(e) => {
            setCollege(e.target.value ? Number(e.target.value) : undefined);
            setPage(1);
          }}
        >
          <option value="">All colleges</option>
          {colleges.data?.items.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Status"
          value={status ?? ""}
          onChange={(e) => {
            setStatus(e.target.value || undefined);
            setPage(1);
          }}
        >
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.charAt(0) + s.slice(1).toLowerCase()}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        data={list.data?.items}
        columns={cols}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        onRowClick={(r) => nav(`/participants/${r.id}`)}
        empty={dq || category || college || status ? "No participant matches these filters" : "No participants registered yet"}
        footer={list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
      />
      {canManage && (
        <ParticipantDialog open={registering} onOpenChange={setRegistering} editionId={editionId} showContact={showContact} onSaved={(e) => nav(`/participants/${e.id}`)} />
      )}
    </div>
  );
}
