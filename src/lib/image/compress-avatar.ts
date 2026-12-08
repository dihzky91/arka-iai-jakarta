/**
 * Kompresi & resize avatar di sisi browser sebelum upload.
 *
 * Mengapa perlu:
 * - Foto kamera HP sering berukuran 5–12 MB, sedangkan Server Action di Vercel
 *   memiliki batas keras payload 4.5 MB.
 * - Avatar hanya ditampilkan sebagai thumbnail lingkaran (24px–64px), sehingga
 *   ukuran 512x512 px (~40–150 KB) sudah sangat tajam sekaligus hemat bandwidth.
 */

export const AVATAR_MAX_DIMENSION = 512;
export const AVATAR_MAX_UPLOAD_BYTES = 3.5 * 1024 * 1024; // aman di bawah batas 4.5 MB Vercel

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          "Gambar tidak dapat dibaca browser. Gunakan file PNG, JPG, atau WebP yang valid.",
        ),
      );
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Resize gambar avatar ke maksimal 512x512 (center-crop square) dan kompres ke WebP/JPEG.
 */
export async function compressAvatarFile(file: File): Promise<File> {
  const img = await loadImageFromFile(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (!srcWidth || !srcHeight) {
    throw new Error("Dimensi gambar tidak valid.");
  }

  // Center-crop ke rasio 1:1 agar pas di bingkai avatar lingkaran
  const side = Math.min(srcWidth, srcHeight);
  const sx = Math.floor((srcWidth - side) / 2);
  const sy = Math.floor((srcHeight - side) / 2);
  const targetSize = Math.min(side, AVATAR_MAX_DIMENSION);

  const canvas = document.createElement("canvas");
  canvas.width = targetSize;
  canvas.height = targetSize;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser tidak mendukung pemrosesan gambar.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

  // Coba WebP dulu (ukuran paling kecil); fallback ke JPEG jika browser tidak mendukung WebP encode
  let blob = await canvasToBlob(canvas, "image/webp", 0.85);
  let outputType = "image/webp";
  let ext = "webp";

  if (!blob || blob.type !== "image/webp") {
    blob = await canvasToBlob(canvas, "image/jpeg", 0.85);
    outputType = "image/jpeg";
    ext = "jpg";
  }

  if (!blob) {
    throw new Error("Gagal mengompresi foto profil.");
  }

  if (blob.size > AVATAR_MAX_UPLOAD_BYTES) {
    const smaller = await canvasToBlob(canvas, "image/jpeg", 0.7);
    if (smaller && smaller.size <= AVATAR_MAX_UPLOAD_BYTES) {
      blob = smaller;
      outputType = "image/jpeg";
      ext = "jpg";
    }
  }

  if (blob.size > AVATAR_MAX_UPLOAD_BYTES) {
    throw new Error("Ukuran foto masih terlalu besar setelah dikompresi. Pilih gambar lain.");
  }

  const baseName = file.name.replace(/\.[^.]+$/, "") || "avatar";
  return new File([blob], `${baseName}.${ext}`, {
    type: outputType,
    lastModified: Date.now(),
  });
}
