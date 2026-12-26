import { isNative } from './native';

/** Cartella diversa da quella del vecchio Diario: i suoi backup non si toccano. */
const FOLDER = 'Diario 6';

/** Salvataggio e scelta di file, web e Android. */

export async function saveFile(
  name: string,
  data: Uint8Array | string,
  mime: string,
): Promise<'saved' | 'shared'> {
  if (isNative()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const base64 = typeof data === 'string' ? btoa(unescape(encodeURIComponent(data))) : bytesToBase64(data);
    const path = `${FOLDER}/${name}`;
    const res = await Filesystem.writeFile({
      path,
      data: base64,
      directory: Directory.Documents,
      recursive: true,
    });
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: name, url: res.uri });
      return 'shared';
    } catch {
      return 'saved';
    }
  }
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'saved';
}

/** Scrive un file nella cartella Documenti/Diario 6 (backup automatico B6 su APK). */
export async function writeDocument(path: string, data: Uint8Array) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  await Filesystem.writeFile({
    path: `${FOLDER}/${path}`,
    data: bytesToBase64(data),
    directory: Directory.Documents,
    recursive: true,
  });
}

export async function listDocuments(): Promise<string[]> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  try {
    const r = await Filesystem.readdir({ path: FOLDER, directory: Directory.Documents });
    return r.files.map((f) => f.name);
  } catch {
    return [];
  }
}
export async function deleteDocument(name: string) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  await Filesystem.deleteFile({ path: `${FOLDER}/${name}`, directory: Directory.Documents });
}

export function pickFiles(accept: string, multiple = false, capture?: 'environment'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    if (capture) input.setAttribute('capture', capture);
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve([...(input.files ?? [])]);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

export function bytesToBase64(u: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < u.length; i += chunk) s += String.fromCharCode(...u.subarray(i, i + chunk));
  return btoa(s);
}

export function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
