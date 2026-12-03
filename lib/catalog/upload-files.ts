/**
 * Catalogue upload files (client side). The save endpoint takes up to 4 MB (Vercel's limit), so a bigger
 * file is re-encoded as high-quality JPEG up to 4,096 px on the long edge: enough for every print size.
 * Used by the single and bulk upload pages. Never shrink a design to analysis size before saving: a 1,024 px
 * design prints Small at about 115 dpi.
 */

export const MAX_SAVE_BYTES = 3.9 * 1024 * 1024; // the save endpoint takes up to 4 MB

export function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image'));
    img.src = URL.createObjectURL(file);
  });
}

/** Re-encode as JPEG within maxDim, stepping quality/size down until it is under maxBytes */
export async function shrink(file: File, maxDim: number, maxBytes: number): Promise<File> {
  const img = await loadImage(file);
  try {
    return await encodeUnder(file, img, maxDim, maxBytes);
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

export async function encodeUnder(file: File, img: HTMLImageElement, maxDim: number, maxBytes: number): Promise<File> {
  let dim = Math.min(maxDim, Math.max(img.naturalWidth, img.naturalHeight));
  let quality = 0.92;
  for (let attempt = 0; attempt < 8; attempt++) {
    const scale = dim / Math.max(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
    if (blob && blob.size <= maxBytes) {
      return new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    }
    if (quality > 0.8) quality -= 0.04; else dim = Math.round(dim * 0.85);
  }
  throw new Error('Could not make this image small enough to upload');
}

/** The file to save: the original when it fits, otherwise a high-quality re-encode */
export async function fileForSaving(file: File): Promise<File> {
  if (file.size <= MAX_SAVE_BYTES && /image\/(jpeg|png|webp)/.test(file.type)) return file;
  return shrink(file, 4096, MAX_SAVE_BYTES);
}

