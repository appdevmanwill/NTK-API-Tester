/**
 * Client-side avatar processing (no Firebase imports — pure DOM utilities).
 *
 * Pipeline: validate file type -> validate source size -> center-crop to a
 * square -> downscale to AVATAR_SIZE px -> encode WebP (JPEG fallback) ->
 * keep shrinking quality/size until the data URL fits the byte budget.
 *
 * Full-resolution photographs are NEVER uploaded: only the small processed
 * data URL is persisted to profiles/{uid}.
 */
import {
  ACCEPTED_AVATAR_TYPES,
  TARGET_AVATAR_BYTES,
} from "../auth/accessCore";

/** Output avatar dimensions (square). */
export const AVATAR_SIZE = 256;

/** Reject absurdly large source files before decoding. */
export const MAX_SOURCE_FILE_BYTES = 8 * 1024 * 1024;

export class AvatarValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AvatarValidationError";
  }
}

export interface AvatarResult {
  dataUrl: string;
  bytes: number;
  format: "image/webp" | "image/jpeg";
}

/** Validate a user-selected file before any processing. */
export function validateAvatarFile(file: { type: string; size: number }): void {
  if (!ACCEPTED_AVATAR_TYPES.includes(file.type)) {
    throw new AvatarValidationError("Unsupported image type — use PNG, JPEG, or WebP.");
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new AvatarValidationError("Image is too large (over 8 MB).");
  }
  if (file.size <= 0) {
    throw new AvatarValidationError("Image file is empty.");
  }
}

function loadImage(blobUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new AvatarValidationError("Image could not be read."));
    img.src = blobUrl;
  });
}

/** Center-crop to a square and downscale to target px on a canvas. */
export function cropToSquare(
  img: { width: number; height: number },
  draw: (ctx: CanvasRenderingContext2D, sx: number, sy: number, s: number) => void,
): HTMLCanvasElement {
  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new AvatarValidationError("Canvas is unavailable in this browser.");
  draw(ctx, sx, sy, side);
  return canvas;
}

/**
 * Process a selected image file into a small square avatar data URL within
 * the byte budget. Throws AvatarValidationError for invalid input.
 */
export async function processAvatarFile(file: Blob & { type: string; size: number }): Promise<AvatarResult> {
  validateAvatarFile(file);
  const blobUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(blobUrl);
    const canvas = cropToSquare(img, (ctx, sx, sy, side) => {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img as CanvasImageSource, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    });
    // Try WebP at decreasing quality, then JPEG, then smaller canvases.
    const attempts: Array<{ format: "image/webp" | "image/jpeg"; quality: number; scale: number }> = [];
    for (const quality of [0.9, 0.82, 0.72, 0.6]) attempts.push({ format: "image/webp", quality, scale: 1 });
    for (const quality of [0.85, 0.75, 0.65]) attempts.push({ format: "image/jpeg", quality, scale: 1 });
    for (const scale of [0.75, 0.6, 0.5]) attempts.push({ format: "image/webp", quality: 0.8, scale });

    for (const attempt of attempts) {
      let output = canvas;
      if (attempt.scale < 1) {
        const scaled = document.createElement("canvas");
        scaled.width = Math.round(AVATAR_SIZE * attempt.scale);
        scaled.height = scaled.width;
        const sctx = scaled.getContext("2d");
        if (!sctx) break;
        sctx.imageSmoothingQuality = "high";
        sctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
        output = scaled;
      }
      const dataUrl = output.toDataURL(attempt.format, attempt.quality);
      if (dataUrl.length <= TARGET_AVATAR_BYTES) {
        return { dataUrl, bytes: dataUrl.length, format: attempt.format };
      }
    }
    throw new AvatarValidationError("Image could not be compressed enough — try a simpler image.");
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
