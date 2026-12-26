/** Ridimensionamento delle foto (F2) e miniature, nel browser. */

export interface Processed {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

export const THUMB_SIDE = 360;

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* alcuni formati non sono supportati: si prova con <img> */
    }
  }
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      res(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      rej(new Error('Immagine non leggibile'));
    };
    img.src = url;
  });
}

function draw(
  src: ImageBitmap | HTMLImageElement,
  maxSide: number,
  quality: number,
): Promise<{ blob: Blob; w: number; h: number }> {
  const sw = 'naturalWidth' in src ? src.naturalWidth : src.width;
  const sh = 'naturalHeight' in src ? src.naturalHeight : src.height;
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * s));
  const h = Math.max(1, Math.round(sh * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return new Promise((res, rej) =>
    c.toBlob(
      (b) => (b ? res({ blob: b, w, h }) : rej(new Error('Compressione non riuscita'))),
      'image/jpeg',
      quality,
    ),
  );
}

export async function processPhoto(file: Blob, maxSide: number, quality: number): Promise<Processed> {
  const img = await decode(file);
  const full = await draw(img, maxSide, quality);
  const thumb = await draw(img, THUMB_SIDE, 0.72);
  if ('close' in img) img.close();
  return { full: full.blob, thumb: thumb.blob, width: full.w, height: full.h };
}

export async function makeThumb(file: Blob): Promise<{ thumb: Blob; width: number; height: number }> {
  const img = await decode(file);
  const t = await draw(img, THUMB_SIDE, 0.72);
  const width = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const height = 'naturalHeight' in img ? img.naturalHeight : img.height;
  if ('close' in img) img.close();
  return { thumb: t.blob, width, height };
}
