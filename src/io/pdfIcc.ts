/** Загрузка ICC-профиля sRGB (International Color Consortium, sRGB2014.icc) для PDF/A-2b. */

let cachedIcc: Uint8Array | null = null;

function isIccProfile(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 132) return false;
  const sig = String.fromCharCode(bytes[36] ?? 0, bytes[37] ?? 0, bytes[38] ?? 0, bytes[39] ?? 0);
  return sig === "acsp";
}

export async function loadPdfIccProfileBytes(): Promise<Uint8Array> {
  if (cachedIcc) return cachedIcc;
  if (typeof document === "undefined") throw new Error("ICC-профиль PDF/A доступен только в браузере.");
  const url = new URL("icc/sRGB2014.icc", document.baseURI).toString();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Не удалось загрузить ICC-профиль sRGB для PDF/A (код ${res.status}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!isIccProfile(bytes)) throw new Error("Файл ICC-профиля sRGB повреждён.");
  cachedIcc = bytes;
  return bytes;
}

export function resetPdfIccCache(): void {
  cachedIcc = null;
}
