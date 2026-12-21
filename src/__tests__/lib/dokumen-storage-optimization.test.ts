import { describe, expect, it } from "vitest";
import { repositorySizeError, REPOSITORY_MAX_FILE_BYTES } from "@/lib/dokumen-upload-policy";
import { hasSafeImageDimensions, isStaticPngHeader, optimizeRepositoryImage, repositoryImageMime } from "@/lib/storage/repository-image-optimization";

function pngHeader(width: number, height: number, next = "IDAT") {
  const bytes = new Uint8Array(41);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([...next].map((ch) => ch.charCodeAt(0)), 37);
  return bytes;
}

describe("repository upload optimization", () => {
  it("accepts reported size and exactly 50 MiB", () => {
    expect(repositorySizeError(Math.round(21.4 * 1024 * 1024))).toBeNull();
    expect(repositorySizeError(REPOSITORY_MAX_FILE_BYTES)).toBeNull();
  });
  it("rejects empty, invalid and over-limit sizes", () => {
    for (const size of [0, -1, NaN, 0.5, REPOSITORY_MAX_FILE_BYTES + 1]) {
      expect(repositorySizeError(size)).not.toBeNull();
    }
  });
  it("only recognizes JPEG and PNG for optimization", () => {
    expect(repositoryImageMime("SCAN.JPG")).toBe("image/jpeg");
    expect(repositoryImageMime("scan.png")).toBe("image/png");
    for (const name of ["signed.pdf", "file.docx", "file.xlsx", "archive.zip", "file.webp"]) {
      expect(repositoryImageMime(name)).toBeNull();
    }
  });
  it("skips animated, malformed and oversized PNGs", () => {
    expect(isStaticPngHeader(pngHeader(1000, 1000))).toBe(true);
    expect(isStaticPngHeader(pngHeader(1000, 1000, "acTL"))).toBe(false);
    expect(isStaticPngHeader(new Uint8Array(5))).toBe(false);
    expect(hasSafeImageDimensions(pngHeader(1000, 1000), "image/png")).toBe(true);
    expect(hasSafeImageDimensions(pngHeader(10000, 10000), "image/png")).toBe(false);
  });
  it("rejects a JPEG truncated after repeated marker padding and keeps valid dimensions", () => {
    const truncated = new Uint8Array([255, 216, 255, 255, 255, 255]);
    expect(hasSafeImageDimensions(truncated, "image/jpeg")).toBe(false);
    const valid = new Uint8Array([255, 216, 255, 192, 0, 8, 8, 3, 232, 3, 232, 1]);
    expect(hasSafeImageDimensions(valid, "image/jpeg")).toBe(true);
  });
  it("preserves PDFs byte-for-byte", async () => {
    const file = new File([new Uint8Array(1024 * 1024)], "signed.pdf", {type: "application/pdf"});
    expect(await optimizeRepositoryImage(file)).toBe(file);
  });
});
