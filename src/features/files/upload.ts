import imageCompression from "browser-image-compression";

export const ACCEPTED_EXT = [".jpg", ".jpeg", ".jfif", ".png", ".webp"];
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

/** Client-side pre-check (the server re-validates content). Returns an error message or null. */
export function precheckImage(file: File): string | null {
  const ext = extOf(file.name);
  const type = (file.type || "").toLowerCase();
  if (ext === ".heic" || ext === ".heif" || type.includes("heic") || type.includes("heif"))
    return "HEIC/HEIF photos are not supported. Set the phone camera to JPG (Most Compatible) or convert the photo first.";
  if (!ACCEPTED_EXT.includes(ext)) return "Only JPG, PNG or WebP images are accepted.";
  return null;
}

/** Browser compression before upload: long edge ≈2000 px, JPEG quality ≈0.8 (blueprint §9). */
export async function compressForUpload(file: File): Promise<File> {
  const out = await imageCompression(file, {
    maxWidthOrHeight: 2000,
    initialQuality: 0.8,
    fileType: "image/jpeg",
    useWebWorker: true,
    maxSizeMB: 19,
  });
  const base = file.name.replace(/\.[^.]+$/, "") || "photo";
  return new File([out], `${base}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
}
