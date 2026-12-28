import { MEDIA_MAX_BYTES, MEDIA_MAX_LABEL, sniffMediaType } from '../shared/chat';

const MAX_SIDE = 1280;
const CHUNK = 0x8000; // Small enough for a function call with one argument per byte.

/** Explains a file problem and what to do about it. */
export class MediaError extends Error {}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

/** Redraws a still image as a JPEG. This shrinks it and drops metadata such as the GPS position. */
async function redraw(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new MediaError('This image cannot be read. Attach a different image.');
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff'; // JPEG has no transparency.
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= MEDIA_MAX_BYTES) return blob;
  }
  throw new MediaError(`This image is over ${MEDIA_MAX_LABEL}. Attach a smaller image.`);
}

/** Encodes an image or GIF as base64 for sending. GIFs stay unchanged, because redrawing would stop the animation. */
export async function encodeMedia(file: File): Promise<{ base64: string; dataUrl: string }> {
  const type = sniffMediaType(await toBase64(file.slice(0, 18)));
  if (!type) throw new MediaError('This file is not a supported image. Attach a PNG, JPEG, WebP or GIF.');
  if (type === 'image/gif') {
    if (file.size > MEDIA_MAX_BYTES) throw new MediaError(`This GIF is over ${MEDIA_MAX_LABEL}. Attach a smaller GIF.`);
    const base64 = await toBase64(file);
    return { base64, dataUrl: `data:${type};base64,${base64}` };
  }
  const base64 = await toBase64(await redraw(file));
  return { base64, dataUrl: `data:image/jpeg;base64,${base64}` };
}
