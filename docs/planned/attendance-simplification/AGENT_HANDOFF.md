# Handoff antar-agent

Codex memegang integrasi, arsitektur, database dan keamanan. DeepSeek memegang backend/domain dan otomatisasi uji setelah kontrak dibekukan. Claude memegang frontend/UX dan review independen. [Unit dan ownership](IMPLEMENTATION_TASKS.md)

Mulai unit hanya dari SHA dan gate yang disetujui. Kirim ID tugas, owner, reviewer, keputusan PO/OD dan AF/C terkait, base/HEAD, daftar file dan API/DTO yang berubah, perintah dan exit code, bukti UI/DB memakai fixture sintetis, dampak migrasi/rollback serta risiko. Reviewer menuliskan putusan dan status di progress. Konflik ownership, perubahan kontrak, kegagalan security, kebutuhan DDL atau konfigurasi platform menghentikan bagian terdampak sampai jalur diotorisasi. Bukti menggunakan metadata, tanpa secret, lokasi asli atau data pegawai. Status dokumentasi ini menunggu persetujuan Product Owner untuk A1.
