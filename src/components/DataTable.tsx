import {
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from "@tanstack/react-table";
import type { ReactNode } from "react";
import { cx, EmptyState, ErrorPanel, Loading } from "./ui";

export const tableFeat = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text, basic: sortFn_basic },
});
export type Col<T extends RowData> = ColumnDef<typeof tableFeat, T, any>;

/** Sortable table (TanStack Table v9) with loading/error/empty states and optional row click. */
export function DataTable<T extends RowData>({
  data,
  columns,
  loading,
  error,
  onRetry,
  empty = "Nothing here yet",
  onRowClick,
  rowClassName,
  getRowId,
  dense,
  footer,
}: {
  data: T[] | undefined;
  columns: Col<T>[];
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  getRowId?: (row: T, i: number) => string;
  dense?: boolean;
  footer?: ReactNode;
}) {
  const table = useTable({
    features: tableFeat,
    columns,
    data: data ?? [],
    getRowId: getRowId ? (r: T, i: number) => getRowId(r, i) : undefined,
  });
  if (error) return <ErrorPanel error={error} onRetry={onRetry} />;
  if (loading && !data) return <Loading />;
  const rows = table.getRowModel().rows;
  return (
    <div className="relative overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const sorted = h.column.getIsSorted();
                const canSort = h.column.getCanSort();
                return (
                  <th
                    key={h.id}
                    scope="col"
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600"
                  >
                    {h.isPlaceholder ? null : canSort ? (
                      <button type="button" className="inline-flex items-center gap-1 uppercase" onClick={h.column.getToggleSortingHandler()}>
                        <table.FlexRender header={h} />
                        <span aria-hidden className="text-slate-400">{sorted === "asc" ? "▲" : sorted === "desc" ? "▼" : "↕"}</span>
                      </button>
                    ) : (
                      <table.FlexRender header={h} />
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="p-4">
                {loading ? <Loading /> : typeof empty === "string" ? <EmptyState title={empty} /> : empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={row.id}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                className={cx(onRowClick && "cursor-pointer hover:bg-brand-50", rowClassName?.(row.original))}
              >
                {row.getAllCells().map((cell) => (
                  <td key={cell.id} className={cx("px-3 text-slate-800", dense ? "py-1" : "py-2")}>
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {footer && <div className="border-t border-slate-100 px-3">{footer}</div>}
    </div>
  );
}
