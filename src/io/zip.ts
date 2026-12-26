/**
 * Минимальный офлайн ZIP: чтение (store/deflate) и запись (store) с проверкой CRC32.
 * Используется для XLSX/DOCX и экспорта проекта без внешних библиотек.
 */

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipFileInput {
  name: string;
  data: Uint8Array;
}

/** Собрать ZIP методом store (без сжатия). */
export function writeZipStore(files: ZipFileInput[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = enc.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x0021, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    localParts.push(local, file.data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x0021, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);

    offset += local.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

function readEntries(data: ArrayBuffer): ZipEntry[] {
  const view = new DataView(data);
  const len = data.byteLength;
  let eocd = -1;
  const minPos = Math.max(0, len - 65557);
  for (let i = len - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Файл не является ZIP-архивом: не найден конец центрального каталога.");
  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let off = cdOffset;
  for (let i = 0; i < count; i++) {
    if (off + 46 > len || view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const crc = view.getUint32(off + 16, true);
    const compressedSize = view.getUint32(off + 20, true);
    const uncompressedSize = view.getUint32(off + 24, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOffset = view.getUint32(off + 42, true);
    const nameBytes = new Uint8Array(data, off + 46, nameLen);
    entries.push({ name: decoder.decode(nameBytes), method, crc, compressedSize, uncompressedSize, localOffset });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Среда не поддерживает распаковку deflate (DecompressionStream).");
  }
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/** Прочитать ZIP-архив в карту файлов с проверкой CRC32. */
export async function readZipFiles(data: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const entries = readEntries(data);
  const view = new DataView(data);
  const out = new Map<string, Uint8Array>();
  for (const entry of entries) {
    const lo = entry.localOffset;
    if (lo + 30 > data.byteLength || view.getUint32(lo, true) !== 0x04034b50) {
      throw new Error(`Повреждён ZIP-заголовок файла ${entry.name}.`);
    }
    const nameLen = view.getUint16(lo + 26, true);
    const extraLen = view.getUint16(lo + 28, true);
    const start = lo + 30 + nameLen + extraLen;
    if (start + entry.compressedSize > data.byteLength) {
      throw new Error(`Файл ${entry.name} обрезан.`);
    }
    const compressed = new Uint8Array(data, start, entry.compressedSize);
    let content: Uint8Array;
    if (entry.method === 0) content = compressed.slice();
    else if (entry.method === 8) content = await inflateRaw(compressed);
    else throw new Error(`Неподдерживаемый метод сжатия ZIP: ${entry.method}.`);
    if (entry.uncompressedSize > 0 && content.length !== entry.uncompressedSize) {
      throw new Error(`Размер файла ${entry.name} не совпадает с заголовком ZIP.`);
    }
    if (entry.crc !== 0 && crc32(content) !== entry.crc) {
      throw new Error(`Проверка целостности файла ${entry.name} не пройдена (CRC32).`);
    }
    out.set(entry.name, content);
  }
  return out;
}
