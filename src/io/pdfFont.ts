/** Загрузка встроенного шрифта DejaVu Sans (открытая лицензия) для PDF. */

let cachedFont: Uint8Array | null = null;

export async function loadPdfFontBytes(): Promise<Uint8Array> {
  if (cachedFont) return cachedFont;
  if (typeof document === "undefined") throw new Error("Шрифт PDF доступен только в браузере.");
  const url = new URL("fonts/DejaVuSans.ttf", document.baseURI).toString();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Не удалось загрузить шрифт для PDF (код ${res.status}).`);
  cachedFont = new Uint8Array(await res.arrayBuffer());
  return cachedFont;
}

export function resetPdfFontCache(): void {
  cachedFont = null;
}
