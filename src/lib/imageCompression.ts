export interface CompressedImageResult {
  blob: Blob;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: string;
}

const MAX_DIMENSION = 1600;
const THUMB_MAX_DIMENSION = 400;
const TARGET_MAX_BYTES = 300 * 1024; // ~300 KB per PRD free-tier storage guardrail
const THUMB_MAX_BYTES = 60 * 1024;

async function encodeCanvasWebp(
  bitmap: ImageBitmap,
  maxDimension: number,
  targetBytes: number
): Promise<CompressedImageResult> {
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for image compression');
  }

  ctx.drawImage(bitmap, 0, 0, width, height);

  const qualities = [0.82, 0.68, 0.55, 0.42, 0.3];
  let bestBlob: Blob | null = null;

  for (const q of qualities) {
    const candidate = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', q)
    );
    if (!candidate) continue;
    bestBlob = candidate;
    if (candidate.size <= targetBytes) {
      break;
    }
  }

  if (!bestBlob) {
    throw new Error('Failed to encode WebP image');
  }

  return {
    blob: bestBlob,
    width,
    height,
    sizeBytes: bestBlob.size,
    mimeType: bestBlob.type || 'image/webp',
  };
}

/**
 * Compresses an image File/Blob in the browser to <= 1600px and ~300 KB (WebP) before upload.
 */
export async function compressImageForUpload(file: Blob): Promise<CompressedImageResult> {
  const bitmap = await createImageBitmap(file);
  try {
    return await encodeCanvasWebp(bitmap, MAX_DIMENSION, TARGET_MAX_BYTES);
  } finally {
    bitmap.close();
  }
}

/**
 * Generates an ~400px WebP thumbnail for fast list/board rendering alongside the main upload.
 */
export async function createThumbnailForUpload(file: Blob): Promise<CompressedImageResult> {
  const bitmap = await createImageBitmap(file);
  try {
    return await encodeCanvasWebp(bitmap, THUMB_MAX_DIMENSION, THUMB_MAX_BYTES);
  } finally {
    bitmap.close();
  }
}
