import { useRef, useState } from "react";
import { cx } from "@/components/ui";
import { checkXlsx } from "./types";

/** Drag-and-drop / click picker for one .xlsx file with client-side type + size checks. */
export function FileDrop({
  file,
  onFile,
  disabled,
  label = "Drop an .xlsx file here or click to choose",
}: {
  file: File | null;
  onFile: (f: File | null, error: string | null) => void;
  disabled?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const accept = (f: File | undefined | null) => {
    if (!f) return;
    const err = checkXlsx(f);
    onFile(err ? null : f, err);
  };
  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={disabled}
      onClick={() => !disabled && ref.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !disabled) {
          e.preventDefault();
          ref.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) accept(e.dataTransfer.files?.[0]);
      }}
      className={cx(
        "flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-5 text-center text-sm",
        over ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-slate-50 hover:bg-slate-100",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span aria-hidden className="text-2xl text-slate-400">
        ⇪
      </span>
      {file ? (
        <span className="mt-1 font-medium text-slate-800">
          {file.name} <span className="text-slate-500">({(file.size / 1024).toFixed(0)} KB)</span>
        </span>
      ) : (
        <span className="mt-1 text-slate-600">{label}</span>
      )}
      <span className="mt-0.5 text-xs text-slate-500">.xlsx only · max 5 MB</span>
      <input
        ref={ref}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        data-testid="file-input"
        disabled={disabled}
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
