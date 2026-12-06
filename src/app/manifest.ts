import type { MetadataRoute } from "next";
import { APP_BRAND_DESCRIPTION, APP_BRAND_NAME } from "@/lib/branding";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${APP_BRAND_NAME} — IAI Wilayah DKI Jakarta`,
    short_name: "ARKA",
    description: APP_BRAND_DESCRIPTION,
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#0f4c81",
    lang: "id",
    categories: ["business", "productivity"],
    icons: [
      {
        src: "/iai-logo.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/iai-logo.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
