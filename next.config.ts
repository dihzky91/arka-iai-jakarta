import type { NextConfig } from "next";

function parseOrigins(value?: string): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

const envServerActionOrigins = parseOrigins(
  process.env.SERVER_ACTIONS_ALLOWED_ORIGINS,
);
const envAllowedDevOrigins = parseOrigins(process.env.NEXT_ALLOWED_DEV_ORIGINS);
const defaultDevTunnelOrigins =
  process.env.NODE_ENV === "development"
    ? ["*.devtunnels.ms", "localhost:6700"]
    : [];
const serverActionsAllowedOrigins = Array.from(
  new Set([...defaultDevTunnelOrigins, ...envServerActionOrigins]),
);
const allowedDevOrigins = Array.from(
  new Set([...defaultDevTunnelOrigins, ...envAllowedDevOrigins]),
);

const nextConfig: NextConfig = {
  // Paket server-only yang perlu dijalankan di Node.js tanpa di-bundle Turbopack
  serverExternalPackages: [
    "@react-pdf/renderer",
    "qrcode",
    "@simplewebauthn/server",
    "web-push",
  ],


  // Aktifkan strict mode React
  reactStrictMode: true,

  // Untuk akses via reverse proxy/port-forward (mis. devtunnels).
  experimental: {
    serverActions: {
      allowedOrigins: serverActionsAllowedOrigins,
      bodySizeLimit: "10mb",
    },
  },

  // Allow cross-origin requests ke dev server dari origin tepercaya.
  allowedDevOrigins,

  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
        ],
      },
    ];
  },

  async redirects() {
    return [
      {
        source: "/jadwal-otomatis/honorarium",
        destination: "/keuangan/honorarium/pengajuan",
        permanent: true,
      },
      {
        source: "/jadwal-otomatis/honorarium/:batchId",
        destination: "/keuangan/honorarium/pengajuan/:batchId",
        permanent: true,
      },
      {
        source: "/jadwal-ujian/materi",
        destination: "/jadwal-otomatis/master-data?tab=materi-ujian",
        permanent: true,
      },
      {
        source: "/jadwal-ujian/kelas",
        destination: "/jadwal-otomatis/master-data?tab=kelas-ujian",
        permanent: true,
      },
      {
        source: "/jadwal-ujian/pengaturan",
        destination: "/jadwal-otomatis/master-data?tab=pengaturan-ujian",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
