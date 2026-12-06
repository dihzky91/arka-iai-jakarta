import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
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
  const iconUrl = settings.faviconUrl || "/iai-logo.png";
  return {
    title: settings.namaSistem,
    description: APP_BRAND_DESCRIPTION,
    applicationName: "ARKA",
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "ARKA",
    },
    formatDetection: {
      telephone: false,
    },
    icons: {
      icon: iconUrl,
      apple: "/iai-logo.png",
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
          {children}
        </ThemeProvider>
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
