# Harness DV-05 (sementara, bukan route aplikasi)

`page.tsx.txt` adalah halaman server sementara yang merender `DashboardShell` + `DashboardContent` asli dengan data sintetis (tanpa DB). Untuk memakainya secara lokal salin ke `src/app/dv05-harness/page.tsx` (jangan di-commit; tambahkan ke `.git/info/exclude`), jalankan `next dev --port 6700`, lalu `NODE_PATH=$(npm root -g) node matrix.js` (dan `themes.js`, `behav.js`, `dnd.js`, `shots.js <tag>`). `axe-core` dibutuhkan untuk `themes.js`. Cookie `better-auth.session_token` dummy hanya melewati `proxy.ts`. Query: `profile=staff|admin`, `tab`, `data=full|empty`, `clock=none|in|done`, `required=0`, `banner=1`.
Hasil mentah: `matrix.json`, `themes.json`.
