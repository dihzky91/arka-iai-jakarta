import { describe, expect, it, vi } from "vitest";
import {
  addHostedKeyPrefix,
  buildHostedSignedDownloadUrl,
  isHostedKey,
  sanitizeHostedObjectKey,
  signHostedPayload,
  stripHostedKeyPrefix,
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
