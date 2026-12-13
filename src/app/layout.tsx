import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { PwaInstallPrompt } from "@/components/pwa/PwaInstallPrompt";
import { APP_BRAND_DESCRIPTION } from "@/lib/branding";
import { COLOR_THEME_IDS } from "@/lib/color-themes";
import { getSystemSettings } from "@/server/actions/systemSettings";
import "@/styles/globals.css";

const inter = localFont({
  src: [
    { path: "../assets/fonts/inter-latin-400.ttf", weight: "400", style: "normal" },
    { path: "../assets/fonts/inter-latin-500.ttf", weight: "500", style: "normal" },
    { path: "../assets/fonts/inter-latin-600.ttf", weight: "600", style: "normal" },
    { path: "../assets/fonts/inter-latin-700.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-inter",
  display: "swap",
});

const outfit = localFont({
  src: [
    { path: "../assets/fonts/outfit-latin-400.ttf", weight: "400", style: "normal" },
    { path: "../assets/fonts/outfit-latin-500.ttf", weight: "500", style: "normal" },
    { path: "../assets/fonts/outfit-latin-600.ttf", weight: "600", style: "normal" },
    { path: "../assets/fonts/outfit-latin-700.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-outfit",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#0f4c81",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSystemSettings();
  const iconUrl = settings.faviconUrl || "/favicon.png";
  return {
    title: settings.namaSistem,
    description: APP_BRAND_DESCRIPTION,
    applicationName: "ARKA",
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "ARKA",
      startupImage: [
        {
          url: "/splash/splash-750x1334.png",
          media:
            "(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-828x1792.png",
          media:
            "(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1125x2436.png",
          media:
            "(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1170x2532.png",
          media:
            "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1179x2556.png",
          media:
            "(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1206x2622.png",
          media:
            "(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1284x2778.png",
          media:
            "(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1290x2796.png",
          media:
            "(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1320x2868.png",
          media:
            "(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1536x2048.png",
          media:
            "(device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-1668x2388.png",
          media:
            "(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
        },
        {
          url: "/splash/splash-2048x2732.png",
          media:
            "(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
        },
      ],
    },
    formatDetection: {
      telephone: false,
    },
    icons: {
      icon: iconUrl,
      shortcut: iconUrl,
      apple: "/icons/apple-touch-icon.png",
    },
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body className={`${inter.variable} ${outfit.variable} font-sans min-h-screen bg-background text-foreground antialiased transition-colors duration-200`}>
        <ThemeProvider
          attribute="data-theme"
          themes={COLOR_THEME_IDS}
          defaultTheme="ocean"
          enableSystem={false}
          storageKey="arka-color-theme"
          disableTransitionOnChange={false}
        >
          <PwaInstallPrompt />
          {children}
        </ThemeProvider>
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
