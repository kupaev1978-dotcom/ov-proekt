/**
 * Растеризация SVG в PNG средствами браузера (canvas) для вставки схем и графиков в Word.
 * Доступно только в браузере; размеры берутся из viewBox.
 */

export interface PngImage {
  png: Uint8Array;
  widthPx: number;
  heightPx: number;
}

function normalizeSvgColors(svg: string): string {
  return svg
    .replace(/var\(--card\)/g, "#ffffff")
    .replace(/var\(--border\)/g, "#e2e8f0")
    .replace(/var\(--text\)/g, "#0f172a")
    .replace(/var\(--muted\)/g, "#64748b")
    .replace(/var\(--accent\)/g, "#0f766e")
    .replace(/var\(--head-bg\)/g, "#f8fafc")
    .replace(/currentColor/g, "#0f172a");
}

export async function svgToPng(svg: string, maxWidth = 900): Promise<PngImage> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("Растеризация SVG доступна только в браузере.");
  }
  const clean = normalizeSvgColors(svg);
  const vb = /viewBox="([\d.\-]+)\s+([\d.\-]+)\s+([\d.]+)\s+([\d.]+)"/.exec(clean);
  let width = vb ? Number(vb[3]) : 640;
  let height = vb ? Number(vb[4]) : 360;
  if (!(width > 0) || !(height > 0)) {
    width = 640;
    height = 360;
  }
  const scale = Math.min(2, maxWidth / width);
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));
  const withSize = clean.includes("xmlns=") ? clean : clean.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  const blob = new Blob([withSize], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Не удалось загрузить SVG для растеризации."));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas недоступен.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!pngBlob) throw new Error("Не удалось получить PNG.");
    const buf = await pngBlob.arrayBuffer();
    return { png: new Uint8Array(buf), widthPx: outW, heightPx: outH };
  } finally {
    URL.revokeObjectURL(url);
  }
}
