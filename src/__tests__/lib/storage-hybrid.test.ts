import { describe, expect, it, vi } from "vitest";
import {
  buildFileAccessUrl,
  canUseOfficeOnlineViewer,
  sanitizeDownloadFileName,
  stripTimestampPrefix,
} from "@/lib/storage/file-url";
import { resolveCloudinaryUploadParams } from "@/lib/storage/providers/cloudinary";
import { extractStorageKeyFromUrl } from "@/lib/storage/cleanup";
import {
  extractHostedObjectKeyFromRef,
  findOrphanObjects,
} from "@/lib/storage/orphans";
import {
  addHostedKeyPrefix,
  buildHostedDirectUploadTicket,
  buildHostedSignedDownloadUrl,
  isHostedKey,
  sanitizeHostedObjectKey,
  signHostedDownloadOptions,
  signHostedPayload,
  stripHostedKeyPrefix,
  verifyHostedDirectUploadSignature,
  verifyHostedSignature,
} from "@/lib/storage/hosted-signing";
import { HostedStorageProvider } from "@/lib/storage/providers/hosted";
import { HybridStorageProvider } from "@/lib/storage/providers/hybrid";
import type { StorageProvider, StorageUploadInput, StorageUploadResult } from "@/lib/storage/types";

describe("hosted-signing", () => {
  const secret = "super-secret-key-for-unit-testing-32-chars";

  it("sanitizes valid keys and rejects traversal/invalid characters", () => {
    expect(sanitizeHostedObjectKey("/prod/surat-masuk/123-file.pdf")).toBe(
      "prod/surat-masuk/123-file.pdf",
    );
    expect(sanitizeHostedObjectKey("prod\\tft\\1\\cv.pdf")).toBe("prod/tft/1/cv.pdf");
    expect(sanitizeHostedObjectKey("../etc/passwd")).toBeNull();
    expect(sanitizeHostedObjectKey("prod/../secret.pdf")).toBeNull();
    expect(sanitizeHostedObjectKey("prod/file\0.pdf")).toBeNull();
    expect(sanitizeHostedObjectKey("prod/nama file spasi.pdf")).toBeNull();
    expect(sanitizeHostedObjectKey("")).toBeNull();
  });

  it("handles hosted/ prefix helpers consistently", () => {
    expect(addHostedKeyPrefix("prod/surat-masuk/a.pdf")).toBe("hosted/prod/surat-masuk/a.pdf");
    expect(addHostedKeyPrefix("hosted/prod/surat-masuk/a.pdf")).toBe(
      "hosted/prod/surat-masuk/a.pdf",
    );
    expect(isHostedKey("hosted/prod/surat-masuk/a.pdf")).toBe(true);
    expect(isHostedKey("prod/surat-masuk/a.pdf")).toBe(false);
    expect(stripHostedKeyPrefix("hosted/prod/surat-masuk/a.pdf")).toBe(
      "prod/surat-masuk/a.pdf",
    );
  });

  it("signs and verifies HMAC payloads with expiration checks", () => {
    const now = 1_750_000_000;
    const exp = now + 60;
    const key = "prod/surat-masuk/2026-dokumen.pdf";
    const sig = signHostedPayload(secret, "download", key, exp);

    expect(
      verifyHostedSignature({
        secret,
        action: "download",
        objectKey: key,
        expiresAtUnix: exp,
        signature: sig,
        nowUnix: now,
      }),
    ).toBe(true);

    // Expired
    expect(
      verifyHostedSignature({
        secret,
        action: "download",
        objectKey: key,
        expiresAtUnix: exp,
        signature: sig,
        nowUnix: exp + 1,
      }),
    ).toBe(false);

    // Tampered key
    expect(
      verifyHostedSignature({
        secret,
        action: "download",
        objectKey: "prod/surat-masuk/other.pdf",
        expiresAtUnix: exp,
        signature: sig,
        nowUnix: now,
      }),
    ).toBe(false);
  });

  it("builds signed download URL with clamped TTL and valid signature", () => {
    const now = 1_750_000_000;
    const urlStr = buildHostedSignedDownloadUrl({
      baseUrl: "https://storage.iai-jakarta.or.id/",
      secret,
      objectKey: "hosted/prod/honorarium/bukti.pdf",
      ttlSeconds: 5, // below min 15 -> clamped to 15
      nowUnix: now,
    });

    const parsed = new URL(urlStr);
    expect(parsed.origin).toBe("https://storage.iai-jakarta.or.id");
    expect(parsed.pathname).toBe("/index.php");
    expect(parsed.searchParams.get("action")).toBe("download");
    expect(parsed.searchParams.get("key")).toBe("prod/honorarium/bukti.pdf");
    expect(Number(parsed.searchParams.get("exp"))).toBe(now + 15);

    const sig = parsed.searchParams.get("sig") ?? "";
    expect(
      verifyHostedSignature({
        secret,
        action: "download",
        objectKey: "prod/honorarium/bukti.pdf",
        expiresAtUnix: now + 15,
        signature: sig,
        nowUnix: now,
      }),
    ).toBe(true);
  });
});

describe("HostedStorageProvider", () => {
  const secret = "hosted-provider-test-secret-key-0123456789";

  it("uploads via HMAC-signed POST multipart request and returns /api/files/hosted URL", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const mockFetch = vi.fn<typeof fetch>(async (url, init) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response(JSON.stringify({ ok: true, key: "prod/surat-masuk/test.pdf", size: 11 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const provider = new HostedStorageProvider({
      baseUrl: "https://storage.example.com/",
      secret,
      publicBaseUrl: "/api/files",
      envPrefix: "prod",
      fetchImpl: mockFetch,
    });

    const result = await provider.upload({
      body: Buffer.from("%PDF-1.7 hi"),
      fileName: "Surat Masuk 01.pdf",
      contentType: "application/pdf",
      folder: "surat-masuk",
      publicId: "sm-01",
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(capturedUrl).toBe("https://storage.example.com/index.php?action=upload");
    expect(capturedInit?.method).toBe("POST");

    const headers = capturedInit?.headers as Record<string, string>;
    const ts = Number(headers["X-Storage-Timestamp"]);
    const sig = headers["X-Storage-Signature"];
    expect(sig).toBe(signHostedPayload(secret, "upload", "prod/surat-masuk/sm-01.pdf", ts));

    expect(result).toEqual({
      provider: "hosted",
      key: "hosted/prod/surat-masuk/sm-01.pdf",
      url: "/api/files/hosted/prod/surat-masuk/sm-01.pdf",
      fileName: "Surat-Masuk-01.pdf",
      contentType: "application/pdf",
      size: 11,
    });
  });

  it("deletes via HMAC-signed POST JSON and treats 404 as idempotent success", async () => {
    const mockFetch = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: false, error: "Not found" }), { status: 404 });
    });

    const provider = new HostedStorageProvider({
      baseUrl: "https://storage.example.com",
      secret,
      fetchImpl: mockFetch,
    });

    await expect(provider.delete("hosted/prod/tft/1/cv.pdf")).resolves.toBeUndefined();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe("https://storage.example.com/index.php?action=delete");
    expect(init?.body).toBe(JSON.stringify({ key: "prod/tft/1/cv.pdf" }));
  });

  it("throws a clear error when config is missing", async () => {
    const provider = new HostedStorageProvider({
      baseUrl: "",
      secret: "",
    });

    await expect(
      provider.upload({
        body: Buffer.from("abc"),
        fileName: "a.txt",
        contentType: "text/plain",
      }),
    ).rejects.toThrow("HOSTED_STORAGE_BASE_URL");
  });
});

describe("HybridStorageProvider", () => {
  function createMockProvider(kind: "cloudinary" | "hosted") {
    const uploads: StorageUploadInput[] = [];
    const deletes: string[] = [];

    const provider: StorageProvider = {
      kind,
      upload: vi.fn(async (input: StorageUploadInput): Promise<StorageUploadResult> => {
        uploads.push(input);
        const key =
          kind === "hosted"
            ? `hosted/prod/${input.folder ?? "misc"}/${input.fileName}`
            : `prod/${input.folder ?? "misc"}/${input.fileName}`;
        return {
          provider: kind,
          key,
          url: kind === "hosted" ? `/api/files/${key}` : `https://res.cloudinary.com/demo/${key}`,
          fileName: input.fileName,
          contentType: input.contentType,
          size: 10,
        };
      }),
      delete: vi.fn(async (key: string) => {
        deletes.push(key);
      }),
      getPublicUrl: vi.fn((key: string) =>
        kind === "hosted" ? `/api/files/${key}` : `https://res.cloudinary.com/demo/${key}`,
      ),
    };

    return { provider, uploads, deletes };
  }

  it("routes public/image folders to Cloudinary and document folders to Hostinger", async () => {
    const cloudinaryMock = createMockProvider("cloudinary");
    const hostedMock = createMockProvider("hosted");

    const hybrid = new HybridStorageProvider({
      cloudinary: cloudinaryMock.provider,
      hosted: hostedMock.provider,
      cloudinaryFolders: ["system-identity", "avatars", "certificate-templates"],
    });

    // Cloudinary targets
    for (const folder of [
      "system-identity",
      "avatars",
      "certificate-templates",
      "certificate-templates/2026",
    ]) {
      const res = await hybrid.upload({
        body: Buffer.from("img"),
        fileName: "a.png",
        contentType: "image/png",
        folder,
      });
      expect(res.provider).toBe("cloudinary");
    }

    // Hostinger targets
    for (const folder of [
      "surat-masuk",
      "surat-keluar/draft",
      "surat-keluar/lampiran",
      "surat-keluar/final",
      "honorarium/payment-proofs/batch-1",
      "tft/12/cv",
      "projects/abc",
      "announcements/attachments",
    ]) {
      const res = await hybrid.upload({
        body: Buffer.from("pdf"),
        fileName: "doc.pdf",
        contentType: "application/pdf",
        folder,
      });
      expect(res.provider).toBe("hosted");
      expect(res.key.startsWith("hosted/")).toBe(true);
    }

    expect(cloudinaryMock.uploads).toHaveLength(4);
    expect(hostedMock.uploads).toHaveLength(8);
  });

  it("routes delete() and getPublicUrl() accurately for both new Hostinger keys and legacy Cloudinary keys", async () => {
    const cloudinaryMock = createMockProvider("cloudinary");
    const hostedMock = createMockProvider("hosted");

    const hybrid = new HybridStorageProvider({
      cloudinary: cloudinaryMock.provider,
      hosted: hostedMock.provider,
    });

    await hybrid.delete("hosted/prod/projects/p1/123-lampiran.pdf");
    await hybrid.delete("prod/projects/p1/123-legacy-cloudinary");

    expect(hostedMock.deletes).toEqual(["hosted/prod/projects/p1/123-lampiran.pdf"]);
    expect(cloudinaryMock.deletes).toEqual(["prod/projects/p1/123-legacy-cloudinary"]);

    expect(hybrid.getPublicUrl("hosted/prod/surat-masuk/a.pdf")).toBe(
      "/api/files/hosted/prod/surat-masuk/a.pdf",
    );
    expect(hybrid.getPublicUrl("prod/avatars/user-1")).toBe(
      "https://res.cloudinary.com/demo/prod/avatars/user-1",
    );
  });
});

describe("storage v2 enhancements (direct upload, stats, cleanup, clean filename)", () => {
  const secret = "v2-enhancements-test-secret-0123456789abcdef";

  it("strips timestamp prefix and builds clean preview/download URLs", () => {
    expect(stripTimestampPrefix("1733290000123-SK-2026.pdf")).toBe("SK-2026.pdf");
    expect(stripTimestampPrefix("2026-SK.pdf")).toBe("2026-SK.pdf");
    expect(sanitizeDownloadFileName("SK/2026 \"Final\"\n.pdf")).toBe("SK-2026 -Final-.pdf");

    expect(
      buildFileAccessUrl("/api/files/hosted/prod/surat-masuk/1733290000123-SK.pdf", {
        download: true,
        fileName: "SK Resmi.pdf",
      }),
    ).toBe(
      "/api/files/hosted/prod/surat-masuk/1733290000123-SK.pdf?download=1&filename=SK+Resmi.pdf",
    );

    // External URL untouched
    expect(
      buildFileAccessUrl("https://res.cloudinary.com/demo/image/upload/a.png", {
        download: true,
      }),
    ).toBe("https://res.cloudinary.com/demo/image/upload/a.png");
  });

  it("adds verified optsig when download=true or custom fileName is provided", () => {
    const now = 1_750_000_000;
    const urlStr = buildHostedSignedDownloadUrl({
      baseUrl: "https://storage.iaijakarta.or.id",
      secret,
      objectKey: "hosted/prod/surat-masuk/1733290000123-SK.pdf",
      ttlSeconds: 60,
      nowUnix: now,
      download: true,
      fileName: "Surat Keputusan 2026.pdf",
    });

    const parsed = new URL(urlStr);
    expect(parsed.searchParams.get("download")).toBe("1");
    expect(parsed.searchParams.get("name")).toBe("Surat Keputusan 2026.pdf");
    expect(parsed.searchParams.get("optsig")).toBe(
      signHostedDownloadOptions(
        secret,
        "prod/surat-masuk/1733290000123-SK.pdf",
        now + 60,
        "attachment",
        "Surat Keputusan 2026.pdf",
      ),
    );
  });

  it("creates and verifies HMAC direct upload tickets", () => {
    const now = 1_750_000_000;
    const ticket = buildHostedDirectUploadTicket({
      baseUrl: "https://storage.iaijakarta.or.id/",
      secret,
      objectKey: "prod/projects/p1/1750000000-big.pdf",
      maxBytes: 20 * 1024 * 1024,
      publicBaseUrl: "/api/files",
      ttlSeconds: 180,
      nowUnix: now,
    });

    expect(ticket.uploadUrl).toBe("https://storage.iaijakarta.or.id/index.php?action=direct_upload");
    expect(ticket.key).toBe("hosted/prod/projects/p1/1750000000-big.pdf");
    expect(ticket.url).toBe("/api/files/hosted/prod/projects/p1/1750000000-big.pdf");
    expect(
      verifyHostedDirectUploadSignature({
        secret,
        objectKey: ticket.objectKey,
        maxBytes: ticket.maxBytes,
        expiresAtUnix: ticket.exp,
        signature: ticket.sig,
        nowUnix: now + 10,
      }),
    ).toBe(true);

    // Tampered maxBytes must fail
    expect(
      verifyHostedDirectUploadSignature({
        secret,
        objectKey: ticket.objectKey,
        maxBytes: ticket.maxBytes + 1,
        expiresAtUnix: ticket.exp,
        signature: ticket.sig,
        nowUnix: now + 10,
      }),
    ).toBe(false);
  });

  it("fetches health and stats from Hostinger bridge", async () => {
    const mockFetch = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes("action=health")) {
        return new Response(
          JSON.stringify({ ok: true, service: "arka-hostinger-storage", version: "2.0" }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          version: "2.0",
          totalFiles: 42,
          totalBytes: 12_345_678,
          diskFreeBytes: 100_000_000_000,
          diskTotalBytes: 250_000_000_000,
          folders: [{ name: "surat-masuk", files: 20, bytes: 8_000_000 }],
        }),
        { status: 200 },
      );
    });

    const provider = new HostedStorageProvider({
      baseUrl: "https://storage.iaijakarta.or.id",
      secret,
      envPrefix: "prod",
      fetchImpl: mockFetch,
    });

    const health = await provider.checkHealth();
    expect(health.ok).toBe(true);
    expect(health.bridgeVersion).toBe("2.0");

    const stats = await provider.getStats();
    expect(stats.totalFiles).toBe(42);
    expect(stats.totalBytes).toBe(12_345_678);
    expect(stats.folders).toEqual([{ name: "surat-masuk", files: 20, bytes: 8_000_000 }]);
  });

  it("extracts internal storage keys safely for cleanup and ignores external URLs", () => {
    expect(
      extractStorageKeyFromUrl("/api/files/hosted/prod/surat-masuk/123-a.pdf?download=1"),
    ).toBe("hosted/prod/surat-masuk/123-a.pdf");
    expect(extractStorageKeyFromUrl("/api/files/dev/surat-masuk/123-a.pdf")).toBe(
      "dev/surat-masuk/123-a.pdf",
    );
    expect(extractStorageKeyFromUrl("https://res.cloudinary.com/demo/a.pdf")).toBeNull();
    expect(extractStorageKeyFromUrl("/api/files/hosted/../secret.pdf")).toBeNull();
  });

  it("identifies orphan files accurately while respecting grace period and DB references", () => {
    expect(
      extractHostedObjectKeyFromRef("/api/files/hosted/prod/projects/p1/a.pdf?download=1"),
    ).toBe("prod/projects/p1/a.pdf");
    expect(extractHostedObjectKeyFromRef("hosted/prod/tft/1/cv/cv.pdf")).toBe(
      "prod/tft/1/cv/cv.pdf",
    );
    expect(extractHostedObjectKeyFromRef("https://res.cloudinary.com/demo/img.png")).toBeNull();

    const now = 1_750_000_000;
    const referenced = new Set(["prod/projects/p1/active.pdf"]);
    const objects = [
      // Referenced in DB -> NOT orphan
      { key: "prod/projects/p1/active.pdf", size: 5000, mtime: now - 3600 },
      // Unreferenced, uploaded 5 minutes ago -> skipped by 15-min grace period
      { key: "prod/surat-masuk/recent-draft.pdf", size: 2000, mtime: now - 300 },
      // Unreferenced, uploaded 2 hours ago -> ORPHAN
      { key: "prod/surat-masuk/abandoned.pdf", size: 12000, mtime: now - 7200 },
      // system-tests file, even if recent -> ORPHAN
      { key: "prod/system-tests/test-123.txt", size: 50, mtime: now - 10 },
    ];

    const result = findOrphanObjects(objects, referenced, {
      nowUnix: now,
      graceSeconds: 900,
      envPrefix: "prod",
    });

    expect(result.skippedRecentCount).toBe(1);
    expect(result.totalOrphanBytes).toBe(12050);
    expect(result.orphans.map((o) => o.objectKey)).toEqual([
      "prod/surat-masuk/abandoned.pdf",
      "prod/system-tests/test-123.txt",
    ]);
    expect(result.orphans[0]?.folder).toBe("surat-masuk");
    expect(result.orphans[1]?.folder).toBe("system-tests");
  });

  it("lists objects from Hostinger bridge via HMAC-signed POST action=list", async () => {
    const mockFetch = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe("https://storage.iaijakarta.or.id/index.php?action=list");
      const headers = init?.headers as Record<string, string>;
      const ts = Number(headers["X-Storage-Timestamp"]);
      expect(headers["X-Storage-Signature"]).toBe(signHostedPayload(secret, "list", "*", ts));

      return new Response(
        JSON.stringify({
          ok: true,
          version: "2.1",
          objects: [{ key: "prod/system-tests/a.txt", size: 20, mtime: 1_750_000_000 }],
        }),
        { status: 200 },
      );
    });

    const provider = new HostedStorageProvider({
      baseUrl: "https://storage.iaijakarta.or.id",
      secret,
      envPrefix: "prod",
      fetchImpl: mockFetch,
    });

    const list = await provider.listObjects();
    expect(list).toEqual([{ key: "prod/system-tests/a.txt", size: 20, mtime: 1_750_000_000 }]);
  });

  it("preserves extension for Cloudinary raw uploads (docx/xlsx/zip) and strips it for images/PDFs", () => {
    const docx = resolveCloudinaryUploadParams({
      fileName: "Outline Data Analytics.docx",
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      timestamp: 1795677727758,
    });
    expect(docx).toEqual({
      safeFileName: "Outline-Data-Analytics.docx",
      publicId: "1795677727758-Outline-Data-Analytics.docx",
      resourceType: "raw",
    });

    const pdf = resolveCloudinaryUploadParams({
      fileName: "Surat Resmi.pdf",
      contentType: "application/pdf",
      timestamp: 1795677727758,
    });
    expect(pdf).toEqual({
      safeFileName: "Surat-Resmi.pdf",
      publicId: "1795677727758-Surat-Resmi",
      resourceType: "auto",
    });

    const png = resolveCloudinaryUploadParams({
      fileName: "logo.png",
      contentType: "image/png",
      timestamp: 1795677727758,
    });
    expect(png).toEqual({
      safeFileName: "logo.png",
      publicId: "1795677727758-logo",
      resourceType: "auto",
    });
  });

  it("enables Office Online Viewer only for public HTTPS URLs with an Office extension", () => {
    expect(
      canUseOfficeOnlineViewer(
        "https://res.cloudinary.com/demo/raw/upload/v1/prod/projects/1/1795677727758-Outline.docx",
      ),
    ).toBe(true);

    // Extensionless legacy Cloudinary raw URL -> must fallback to local preview
    expect(
      canUseOfficeOnlineViewer(
        "https://res.cloudinary.com/demo/raw/upload/v1/prod/projects/1/1795677727758-Outline",
      ),
    ).toBe(false);

    // Protected internal API paths (relative or absolute) -> must not be sent to Microsoft
    expect(
      canUseOfficeOnlineViewer("/api/files/hosted/prod/projects/1/1795677727758-Outline.docx"),
    ).toBe(false);
    expect(
      canUseOfficeOnlineViewer(
        "https://arka.iaijakarta.or.id/api/files/hosted/prod/projects/1/1795677727758-Outline.docx",
      ),
    ).toBe(false);

    // Localhost -> not reachable by Microsoft
    expect(canUseOfficeOnlineViewer("https://localhost:6700/files/test.docx")).toBe(false);
  });
});
