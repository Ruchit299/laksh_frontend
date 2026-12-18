import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api, type Paged } from "@/api/client";
import { useMe } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { ConfirmDialog, Dialog, Drawer, Tabs, toast } from "@/components/overlays";
import { Badge, Button, Card, Checkbox, ErrorPanel, Field, Input, PageHeader, Pagination, Select, StatusBadge } from "@/components/ui";
import { useApiMutation } from "@/features/shared/hooks";
import { fmtDateTime } from "@/lib/format";
import { ScopesEditor } from "./ScopesEditor";
import { ROLE_LABEL, type RoleDef, type RoleGrant, type ScopeRow, type UserRow } from "./types";

const PAGE_SIZE = 50;

/** Shows a one-time password exactly once; the value only lives in this component's props. */
export function TempPasswordPanel({ password, email, onDone }: { password: string; email: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3" data-testid="temp-password">
      <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        This temporary password is shown <strong>only once</strong>. Hand it to {email} in person or over a secure channel. They must change it at first sign-in.
      </div>
      <div className="flex items-center gap-2">
        <code className="flex-1 select-all rounded bg-slate-100 px-3 py-2 font-mono text-base" aria-label="Temporary password">
          {password}
        </code>
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(password);
              setCopied(true);
            } catch {
              toast.error("Copy failed: select the text and copy it manually");
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <div className="flex justify-end">
        <Button onClick={onDone}>I have handed it over</Button>
      </div>
    </div>
  );
}

const createSchema = z.object({
  email: z.string().trim().email("Valid email required"),
  full_name: z.string().trim().min(2, "At least 2 characters").max(120),
  roles: z.array(z.string()),
});
type CreateForm = z.infer<typeof createSchema>;

function CreateUserDialog({ open, onOpenChange, roles }: { open: boolean; onOpenChange: (o: boolean) => void; roles: RoleDef[] }) {
  const [created, setCreated] = useState<{ password: string; email: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const form = useForm<CreateForm>({ resolver: zodResolver(createSchema), defaultValues: { email: "", full_name: "", roles: [] } });
  const m = useApiMutation((v: CreateForm) => api.post<UserRow>("/users", v), { invalidate: [["users"]], silentError: true });
  const close = () => {
    setCreated(null);
    setError(null);
    form.reset();
    onOpenChange(false);
  };
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      const u = await m.mutateAsync(v);
      toast.success(`User ${u.email} created`);
      if (u.temporary_password) setCreated({ password: u.temporary_password, email: u.email });
      else close();
    } catch (e) {
      setError(e);
    }
  });
  const selected = form.watch("roles");
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : close())} title={created ? "User created" : "New user"}>
      {created ? (
        <TempPasswordPanel password={created.password} email={created.email} onDone={close} />
      ) : (
        <form onSubmit={submit} className="space-y-3" noValidate>
          <Field label="Email" required error={form.formState.errors.email?.message}>
            <Input type="email" {...form.register("email")} />
          </Field>
          <Field label="Full name" required error={form.formState.errors.full_name?.message}>
            <Input {...form.register("full_name")} />
          </Field>
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Roles (all editions)</legend>
            <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
              {roles.map((r) => (
                <Checkbox
                  key={r.code}
                  label={r.name}
                  checked={selected.includes(r.code)}
                  onChange={(e) =>
                    form.setValue("roles", e.target.checked ? [...selected, r.code] : selected.filter((x) => x !== r.code))
                  }
                />
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-slate-500">A temporary password is generated and shown once. Scopes can be added after creation.</p>
          {!!error && <ErrorPanel error={error} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={m.isPending}>
              Create user
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function RolesEditor({ user, roles }: { user: UserRow; roles: RoleDef[] }) {
  const { data: me } = useMe();
  const [grants, setGrants] = useState<Record<string, number | null | undefined>>(() => {
    const g: Record<string, number | null | undefined> = {};
    user.roles.forEach((r) => (g[r.role] = r.edition_id));
    return g;
  });
  const [error, setError] = useState<unknown>(null);
  const m = useApiMutation((body: { roles: RoleGrant[] }) => api.put<UserRow>(`/users/${user.id}/roles`, body), {
    invalidate: [["users"]],
    success: "Roles saved; the user's sessions were signed out",
    silentError: true,
  });
  return (
    <div className="space-y-3">
      {roles.map((r) => {
        const on = r.code in grants;
        return (
          <div key={r.code} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 p-2">
            <Checkbox
              label={r.name}
              checked={on}
              onChange={(e) =>
                setGrants((g) => {
                  const n = { ...g };
                  if (e.target.checked) n[r.code] = null;
                  else delete n[r.code];
                  return n;
                })
              }
            />
            {on && (
              <Select
                aria-label={`${r.name} edition`}
                className="w-56"
                value={grants[r.code] ?? ""}
                onChange={(e) => setGrants((g) => ({ ...g, [r.code]: e.target.value ? Number(e.target.value) : null }))}
              >
                <option value="">All editions</option>
                {(me?.editions ?? []).map((ed) => (
                  <option key={ed.id} value={ed.id}>
                    Only {ed.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
        );
      })}
      {!!error && <ErrorPanel error={error} />}
      <Button
        loading={m.isPending}
        onClick={async () => {
          setError(null);
          try {
            await m.mutateAsync({ roles: Object.entries(grants).map(([role, ed]) => ({ role, edition_id: ed ?? null })) });
          } catch (e) {
            setError(e);
          }
        }}
      >
        Save roles
      </Button>
    </div>
  );
}

function ProfileEditor({ user }: { user: UserRow }) {
  const [name, setName] = useState(user.full_name);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const m = useApiMutation((body: Partial<UserRow>) => api.patch<UserRow>(`/users/${user.id}`, { ...body, row_version: user.row_version }), {
    invalidate: [["users"]],
    success: "User updated",
    silentError: true,
  });
  const run = async (body: Partial<UserRow>) => {
    setError(null);
    try {
      await m.mutateAsync(body);
      setConfirmDisable(false);
    } catch (e) {
      setError(e);
      setConfirmDisable(false);
    }
  };
  return (
    <div className="space-y-3">
      <Field label="Full name">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button disabled={name.trim().length < 2 || name.trim() === user.full_name} loading={m.isPending} onClick={() => run({ full_name: name.trim() })}>
          Save name
        </Button>
        {user.status === "ACTIVE" ? (
          <Button variant="danger" onClick={() => setConfirmDisable(true)}>
            Disable account
          </Button>
        ) : (
          <Button variant="success" onClick={() => run({ status: "ACTIVE" })}>
            Enable account
          </Button>
        )}
      </div>
      {!!error && <ErrorPanel error={error} />}
      <ConfirmDialog
        open={confirmDisable}
        onOpenChange={setConfirmDisable}
        title="Disable this account?"
        message={`${user.full_name} will be signed out everywhere and cannot sign in until re-enabled.`}
        confirmLabel="Disable"
        danger
        busy={m.isPending}
        onConfirm={() => run({ status: "DISABLED" })}
      />
    </div>
  );
}

function SecurityPanel({ user }: { user: UserRow }) {
  const [temp, setTemp] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"reset" | "signout" | null>(null);
  const reset = useApiMutation(() => api.post<{ temporary_password: string }>(`/users/${user.id}/reset-password`), {
    invalidate: [["users"]],
    onSuccess: (r) => setTemp(r.temporary_password),
  });
  const signout = useApiMutation(() => api.del(`/users/${user.id}/sessions`), { success: "Signed out on all devices" });
  if (temp) return <TempPasswordPanel password={temp} email={user.email} onDone={() => setTemp(null)} />;
  return (
    <div className="space-y-3 text-sm">
      <p>
        Last sign-in: <strong>{fmtDateTime(user.last_login_at)}</strong>
        {user.locked_until && (
          <>
            {" "}
            · <Badge tone="red">Locked until {fmtDateTime(user.locked_until)}</Badge>
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setConfirm("reset")}>
          Reset password
        </Button>
        <Button variant="secondary" onClick={() => setConfirm("signout")}>
          Sign out everywhere
        </Button>
      </div>
      <ConfirmDialog
        open={confirm === "reset"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Reset password?"
        message="A new temporary password is generated, the lockout is cleared and all sessions are signed out."
        confirmLabel="Reset"
        busy={reset.isPending}
        onConfirm={() => reset.mutate(undefined, { onSettled: () => setConfirm(null) })}
      />
      <ConfirmDialog
        open={confirm === "signout"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Sign out on all devices?"
        confirmLabel="Sign out"
        busy={signout.isPending}
        onConfirm={() => signout.mutate(undefined, { onSettled: () => setConfirm(null) })}
      />
    </div>
  );
}

function UserDrawer({ user, roles, onClose }: { user: UserRow; roles: RoleDef[]; onClose: () => void }) {
  const [tab, setTab] = useState("profile");
  const [scopeErr, setScopeErr] = useState<unknown>(null);
  const scopes = useApiMutation((rows: ScopeRow[]) => api.put<UserRow>(`/users/${user.id}/scopes`, { scopes: rows }), {
    invalidate: [["users"]],
    success: "Scopes saved; the user's sessions were signed out",
    silentError: true,
  });
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} title={`${user.full_name} · ${user.email}`}>
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: "profile", label: "Profile" },
          { value: "roles", label: "Roles" },
          { value: "scopes", label: `Scopes (${user.scopes.length})` },
          { value: "security", label: "Security" },
        ]}
      />
      {tab === "profile" && <ProfileEditor key={user.row_version} user={user} />}
      {tab === "roles" && <RolesEditor key={JSON.stringify(user.roles)} user={user} roles={roles} />}
      {tab === "scopes" && (
        <>
          <ScopesEditor
            key={JSON.stringify(user.scopes)}
            initial={user.scopes}
            saving={scopes.isPending}
            onSave={async (rows) => {
              setScopeErr(null);
              try {
                await scopes.mutateAsync(rows);
              } catch (e) {
                setScopeErr(e);
              }
            }}
          />
          {!!scopeErr && <div className="mt-3"><ErrorPanel error={scopeErr} /></div>}
        </>
      )}
      {tab === "security" && <SecurityPanel user={user} />}
    </Drawer>
  );
}

export default function UsersPage() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const users = useQuery({
    queryKey: ["users", q, page],
    queryFn: () => api.get<Paged<UserRow>>("/users", { q, page, page_size: PAGE_SIZE }),
    placeholderData: (prev) => prev,
  });
  const roles = useQuery({ queryKey: ["users", "roles"], queryFn: () => api.get<RoleDef[]>("/users/roles"), staleTime: 600_000 });
  const rows = (users.data?.items ?? []).filter((u) => !status || u.status === status);
  const openUser = users.data?.items.find((u) => u.id === openId) ?? null;

  const columns: Col<UserRow>[] = [
    { accessorKey: "full_name", header: "Name", cell: (c) => <span className="font-medium">{c.row.original.full_name}</span> },
    { accessorKey: "email", header: "Email" },
    {
      id: "roles",
      header: "Roles",
      enableSorting: false,
      cell: (c) => (
        <div className="flex flex-wrap gap-1">
          {c.row.original.roles.length === 0 && <span className="text-xs text-slate-400">none</span>}
          {c.row.original.roles.map((r) => (
            <Badge key={r.role + (r.edition_id ?? "")} tone="blue">
              {ROLE_LABEL[r.role] ?? r.role}
              {r.edition_id ? ` (ed ${r.edition_id})` : ""}
            </Badge>
          ))}
        </div>
      ),
    },
    { id: "scopes", header: "Scopes", accessorFn: (u) => u.scopes.length },
    {
      accessorKey: "status",
      header: "Status",
      cell: (c) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge status={c.row.original.status} />
          {c.row.original.locked_until && new Date(c.row.original.locked_until + "Z") > new Date() && <Badge tone="red">Locked</Badge>}
          {c.row.original.must_change_password && <Badge tone="amber">Must change password</Badge>}
        </div>
      ),
    },
    { accessorKey: "last_login_at", header: "Last sign-in", cell: (c) => fmtDateTime(c.row.original.last_login_at) },
  ];

  return (
    <div>
      <PageHeader title="Users" subtitle="Staff accounts, roles and data scopes" actions={<Button onClick={() => setCreating(true)}>New user</Button>} />
      <Card bodyClassName="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label="Search users"
            placeholder="Search name or email"
            className="max-w-xs"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
          <Select aria-label="Status filter" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Disabled</option>
          </Select>
        </div>
        <DataTable
          data={rows}
          columns={columns}
          loading={users.isLoading}
          error={users.error}
          onRetry={() => users.refetch()}
          onRowClick={(u) => setOpenId(u.id)}
          getRowId={(u) => String(u.id)}
          empty="No users match"
        />
        {users.data && <Pagination page={page} pageSize={PAGE_SIZE} total={users.data.total} onPage={setPage} />}
      </Card>
      <CreateUserDialog open={creating} onOpenChange={setCreating} roles={roles.data ?? []} />
      {openUser && <UserDrawer user={openUser} roles={roles.data ?? []} onClose={() => setOpenId(null)} />}
    </div>
  );
}
