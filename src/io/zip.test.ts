import { describe, it, expect } from "vitest";
import { crc32, readZipFiles, writeZipStore } from "./zip";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

describe("ZIP-модуль", () => {
  it("CRC32 контрольного значения", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("записывает и читает store-архив", async () => {
    const enc = new TextEncoder();
    const zip = writeZipStore([
      { name: "a.txt", data: enc.encode("Привет, мир") },
      { name: "dir/b.bin", data: new Uint8Array([1, 2, 3, 250]) },
    ]);
    const files = await readZipFiles(toArrayBuffer(zip));
    expect(files.size).toBe(2);
    expect(new TextDecoder().decode(files.get("a.txt"))).toBe("Привет, мир");
    expect([...(files.get("dir/b.bin") ?? [])]).toEqual([1, 2, 3, 250]);
  });

  it("обнаруживает повреждение данных по CRC32", async () => {
    const enc = new TextEncoder();
    const name = enc.encode("a.txt");
    const zip = writeZipStore([{ name: "a.txt", data: enc.encode("hello") }]);
    const copy = zip.slice();
    // первый байт данных идёт сразу после локального заголовка (30 байт) и имени файла
    const dataOffset = 30 + name.length;
    copy[dataOffset] = (copy[dataOffset] ?? 0) ^ 0xff;
    await expect(readZipFiles(toArrayBuffer(copy))).rejects.toThrow(/CRC32/);
  });

  it("выдаёт понятную ошибку для не-ZIP файла", async () => {
    const buf = toArrayBuffer(new TextEncoder().encode("это не архив"));
    await expect(readZipFiles(buf)).rejects.toThrow(/ZIP/);
  });
});
