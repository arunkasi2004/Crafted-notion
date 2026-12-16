export interface CompressedImageResult {
  blob: Blob;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: string;
}

const MAX_DIMENSION = 1600;
const TARGET_MAX_BYTES = 300 * 1024; // ~300 KB per PRD free-tier storage guardrail

/**
 * Compresses an image File/Blob in the browser to <= 1600px and ~300 KB (WebP) before upload.
 */
export async function compressImageForUpload(file: Blob): Promise<CompressedImageResult> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Could not initialize 2D canvas for image compression');
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const qualities = [0.82, 0.68, 0.55, 0.42, 0.3];
  let bestBlob: Blob | null = null;

  for (const q of qualities) {
    const candidate = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', q)
    );
    if (!candidate) continue;
    bestBlob = candidate;
    if (candidate.size <= TARGET_MAX_BYTES) {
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
