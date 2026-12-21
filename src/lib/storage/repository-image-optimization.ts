"use client";

const MIN_BYTES = 512 * 1024;
const MAX_PIXELS = 16_000_000;
const PNG_HEADER = [137, 80, 78, 71, 13, 10, 26, 10];

/** Only ordinary JPEG/PNG. Keep originals if unsupported, animated, or not smaller. */
export function repositoryImageMime(name: string): "image/jpeg" | "image/png" | null {
  if (/\.jpe?g$/i.test(name)) return "image/jpeg";
  if (/\.png$/i.test(name)) return "image/png";
  return null;
}

/** A PNG animation must declare acTL before IDAT. Fail closed on truncated headers. */
export function isStaticPngHeader(bytes: Uint8Array): boolean {
  if (!PNG_HEADER.every((value, index) => bytes[index] === value)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 8 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (type === "acTL") return false;
    if (type === "IDAT") return true;
    if (type === "IEND") return false;
    offset += length + 12;
  }
  return false;
}

/** Read dimensions before decoding, preventing huge compressed images from exhausting mobile memory. */
export function hasSafeImageDimensions(bytes: Uint8Array, mime: "image/jpeg" | "image/png"): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const valid = (width: number, height: number) => width > 0 && height > 0 && width * height <= MAX_PIXELS;
  if (mime === "image/png") {
    return bytes.length >= 24 && PNG_HEADER.every((value, index) => bytes[index] === value) &&
      view.getUint32(8) === 13 && String.fromCharCode(...bytes.subarray(12, 16)) === "IHDR" &&
      valid(view.getUint32(16), view.getUint32(20));
  }
  if (bytes[0] !== 255 || bytes[1] !== 216) return false;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 255) return false;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === undefined) return false;
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return false;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      return length >= 8 && valid(view.getUint16(offset + 5), view.getUint16(offset + 3));
    }
    offset += length;
  }
  return false;
}

/** No server CPU or dependencies. Never rescale; JPEG quality is 0.90. */
export async function optimizeRepositoryImage(file: File): Promise<File> {
  const mime = repositoryImageMime(file.name);
  if (!mime || file.size < MIN_BYTES || (file.type && file.type !== mime)) return file;
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    const header = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
    if (mime === "image/png" && !isStaticPngHeader(header)) return file;
    if (!hasSafeImageDimensions(header, mime)) return file;
    bitmap = await createImageBitmap(file);
    if (bitmap.width * bitmap.height > MAX_PIXELS) return file;
    canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas!.toBlob(resolve, mime, 0.90));
    if (!blob || blob.type !== mime || blob.size <= 0 || blob.size >= file.size * 0.9) return file;
    return new File([blob], file.name, { type: mime, lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    bitmap?.close();
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}
