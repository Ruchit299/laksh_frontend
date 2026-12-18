import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderPage } from "@/features/admin/testUtils";
import FilesPage from "./FilesPage";

vi.mock("browser-image-compression", () => ({
  default: vi.fn(async (f: File) => new File([await f.arrayBuffer()], "c.jpg", { type: "image/jpeg" })),
}));

afterEach(() => vi.restoreAllMocks());

const FILE = {
  id: "f-1", edition_id: 1, round_id: null, session_id: null, kind: "PAPER_SCAN", original_name: "sheet1.jpg", mime_type: "image/jpeg",
  file_size: 1234, sha256: "x", uploaded_by: 1, created_at: "2026-11-13T10:00:00", deleted_at: null, purged_at: null,
};

function api(extra?: (c: { method: string; path: string; body: unknown }) => { status?: number; body?: unknown } | undefined) {
  return mockApi((c) => {
    const r = extra?.(c);
    if (r) return r;
    if (c.path.startsWith("/editions/1/rounds")) return { body: [] };
    if (c.method === "GET" && c.path.startsWith("/files")) return { body: { items: [FILE], total: 1, page: 1, page_size: 50 } };
  });
}

describe("FilesPage uploads", () => {
  it("rejects HEIC on the device before any upload request", async () => {
    const { calls } = api();
    renderPage(<FilesPage />);
    const u = userEvent.setup({ applyAccept: false });
    const input = await screen.findByLabelText("Choose photos");
    await u.upload(input, new File(["x"], "IMG_0001.HEIC", { type: "image/heic" }));
    expect(await screen.findByText(/HEIC\/HEIF photos are not supported/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("shows the duplicate paper scan error from the server", async () => {
    api((c) => (c.method === "POST" && c.path === "/files" ? { status: 409, body: { code: "DUPLICATE_PAPER_SCAN", message: "This sheet photo was already uploaded" } } : undefined));
    renderPage(<FilesPage />);
    const u = userEvent.setup();
    await u.upload(await screen.findByLabelText("Choose photos"), new File(["abc"], "sheet.jpg", { type: "image/jpeg" }));
    expect(await screen.findByText(/Duplicate: this sheet photo was already uploaded/)).toBeInTheDocument();
  });

  it("shows duplicate-file warnings returned with a successful attachment upload", async () => {
    api((c) =>
      c.method === "POST" && c.path === "/files"
        ? { status: 201, body: { ...FILE, kind: "ATTACHMENT", warnings: [{ code: "DUPLICATE_FILE_WARNING", message: "An identical file was uploaded before" }] } }
        : undefined,
    );
    renderPage(<FilesPage />);
    const u = userEvent.setup();
    await u.upload(await screen.findByLabelText("Choose photos"), new File(["abc"], "doc.png", { type: "image/png" }));
    expect(await screen.findByText(/Warning: An identical file was uploaded before/)).toBeInTheDocument();
  });
});

describe("FilesPage purge", () => {
  it("requires a reason before purging", async () => {
    const { calls } = api((c) => (c.method === "POST" && c.path.endsWith("/purge") ? { body: FILE } : undefined));
    renderPage(<FilesPage />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: "Purge" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Purge" });
    expect(confirm).toBeDisabled();
    await u.type(within(dialog).getByRole("textbox"), "uploaded by mistake");
    expect(confirm).toBeEnabled();
    await u.click(confirm);
    await vi.waitFor(() => expect(calls.find((c) => c.path === "/admin/files/f-1/purge")?.body).toEqual({ reason: "uploaded by mistake" }));
  });
});
