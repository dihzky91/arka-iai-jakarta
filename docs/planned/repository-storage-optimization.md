# Repository Storage Optimization (RSO-01)
PO approval: 21 Dec 2026. Production HOLD until separate written PO approval.

## Scope
Repository only: 50 MiB per original file, UI preflight and server validation; direct signed Hostinger upload, metadata-only Vercel calls, 3 MiB server fallback in deployed production builds. Sequential uploads; per-file progress; larger-file timeout (10 minutes) and scoped signed ticket (15 minutes). No new dependencies, DB migrations, or cron.
JPEG/PNG optimization in browser, enabled by default with a visible opt-out, same dimensions/format, JPEG quality 0.90, only retain if at least 10% smaller. Metadata can change; preserve originals for evidence and archival fidelity. Skip APNG, malformed and oversized images. PDFs (including signed), Office and ZIP remain untouched; PDF optimization deferred pending a safe opt-in design and signature tests.

## Before staging/UAT
- Vercel Preview for this branch must explicitly use Neon arka-pengembangan and isolated storage prefix, hosted credentials and trusted Preview origin. Do not copy production environment secrets or use production storage for test writes.
- Hostinger bridge config currently documented at 25 MiB; confirm actual settings. For isolated staging bridge set max_file_bytes to 50 * 1024 * 1024, PHP upload_max_filesize >= 64M and post_max_size >= 80M; verify timeouts and CORS. Do not change production bridge before PO approval.
- Validate bridge accepts the exact signed maxBytes and responds with saved size. Existing complete route records a signed claim, but does not independently verify storage existence; follow-up security gate: prove actual object existence, byte length and access controls before production (without expensive whole-storage scans).
- Test 21.4 MiB and 50 MiB PDF/ZIP, reject 50 MiB + 1, empty, forbidden folder, invalid type, slow connection, progress, multi-file, PNG/JPEG opt-out & successful optimization, APNG, signed PDF hash unchanged, preview, download & cleanup. Verify actual stored bytes and metadata via isolated staging.
- Run npm run verify, inspect preview build and user acceptance. Production HOLD until PO confirmation and bridge settings are ready. No production migration required.
