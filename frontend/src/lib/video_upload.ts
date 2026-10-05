/**
 * Client-side validation rules for video uploads.
 *
 * NOTE: This is a UX layer only. The backend must re-validate type and size
 * before accepting or processing any file.
 */

/** 500 MiB (500 * 1024 * 1024 bytes). */
export const MAX_VIDEO_SIZE_BYTES = 500 * 1024 * 1024;

export const MAX_VIDEO_SIZE_LABEL = "500 MB";

type Container = "iso-bmff" | "ebml";

const VIDEO_FORMATS: Record<string, { container: Container }> = {
  mp4: { container: "iso-bmff" },
  mov: { container: "iso-bmff" },
  mkv: { container: "ebml" },
  webm: { container: "ebml" },
};

export const ALLOWED_VIDEO_EXTENSIONS = Object.keys(VIDEO_FORMATS);

const ALLOWED_VIDEO_MIME_TYPES: readonly string[] = [
  "video/mp4",
  "video/quicktime",
  "video/x-matroska",
  "video/matroska",
  "video/webm",
];

/** Value for the <input accept> attribute. */
export const VIDEO_INPUT_ACCEPT = [
  ...ALLOWED_VIDEO_EXTENSIONS.map((ext) => `.${ext}`),
  ...ALLOWED_VIDEO_MIME_TYPES,
].join(",");

export const SUPPORTED_FORMATS_LABEL = ALLOWED_VIDEO_EXTENSIONS.map((ext) =>
  ext.toUpperCase()
).join(", ");

// First atom type found at bytes 4..8 of MP4 / MOV files.
const ISO_BMFF_ATOMS = ["ftyp", "moov", "mdat", "free", "skip", "wide", "pnot"];
// EBML magic number used by Matroska (MKV) and WebM.
const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3];

export type VideoValidationResult =
  | { ok: true; file: File }
  | { ok: false; error: string };

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`;
}

function getExtension(fileName: string): string | null {
  const dot = fileName.lastIndexOf(".");
  if (dot === -1 || dot === fileName.length - 1) return null;
  return fileName.slice(dot + 1).toLowerCase();
}

async function hasValidSignature(
  file: File,
  container: Container
): Promise<boolean> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());

  if (container === "ebml") {
    return (
      header.length >= EBML_MAGIC.length &&
      EBML_MAGIC.every((byte, i) => header[i] === byte)
    );
  }

  if (header.length < 8) return false;
  const atom = String.fromCharCode(...header.slice(4, 8));
  return ISO_BMFF_ATOMS.includes(atom);
}

export async function validateVideoFile(
  file: File
): Promise<VideoValidationResult> {
  const extension = getExtension(file.name);
  const format = extension ? VIDEO_FORMATS[extension] : undefined;

  if (!format) {
    return {
      ok: false,
      error: `Unsupported file type. Upload a ${SUPPORTED_FORMATS_LABEL} video.`,
    };
  }

  if (file.size === 0) {
    return { ok: false, error: "This file is empty. Choose a different video." };
  }

  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    return {
      ok: false,
      error: `This video is larger than the ${MAX_VIDEO_SIZE_LABEL} limit. Choose a smaller file.`,
    };
  }

  // Some browsers report an empty MIME type (common for .mkv), so only
  // reject when a type is reported and it is not an allowed video type.
  if (file.type !== "" && !ALLOWED_VIDEO_MIME_TYPES.includes(file.type)) {
    return {
      ok: false,
      error: `Unsupported file type. Upload a ${SUPPORTED_FORMATS_LABEL} video.`,
    };
  }

  try {
    if (!(await hasValidSignature(file, format.container))) {
      return {
        ok: false,
        error: "This file is not a valid video or may be corrupted.",
      };
    }
  } catch {
    return {
      ok: false,
      error: "Could not read this file. Check that it still exists and try again.",
    };
  }

  return { ok: true, file };
}