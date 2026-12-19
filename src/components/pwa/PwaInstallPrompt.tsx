"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PUSH_SUBSCRIPTION_CHANGED_EVENT } from "@/lib/pwa-push";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_STORAGE_KEY = "arka-pwa-install-dismissed-at";
const DISMISS_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari

function isDismissedRecently(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const timestamp = Number(raw);
    return Number.isFinite(timestamp) && Date.now() - timestamp < DISMISS_DURATION_MS;
  } catch {
    return false;
  }
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  return isIos && isSafari;
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "ARKA_PUSH_SUBSCRIPTION_CHANGED") {
        window.dispatchEvent(new CustomEvent(PUSH_SUBSCRIPTION_CHANGED_EVENT));
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Abaikan jika gagal registrasi (mis. lingkungan non-HTTPS / browser tidak mendukung)
      });
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    if (isStandaloneMode() || isDismissedRecently()) {
      return () => {
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.removeEventListener("message", handleSwMessage);
        }
      };
    }

    setDismissed(false);

    if (isIosSafari()) {
      setShowIosGuide(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowIosGuide(false);
      setDismissed(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage error
    }
  }

  async function handleInstallClick() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      setDismissed(true);
    }
  }

  if (dismissed || (!deferredPrompt && !showIosGuide)) {
    return null;
  }

  return (
    <div className="max-w-md rounded-2xl border border-border bg-background/95 p-3.5 shadow-lg backdrop-blur max-lg:m-3 lg:fixed lg:right-4 lg:bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.5rem)] lg:z-50">
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icons/icon-192x192.png"
          alt="ARKA"
          className="h-10 w-10 shrink-0 rounded-xl object-contain"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            Install Aplikasi ARKA
          </p>
          {deferredPrompt ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Tambahkan ARKA ke layar utama untuk akses lebih cepat seperti aplikasi native.
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Ketuk ikon{" "}
              <Share className="mx-0.5 inline h-3.5 w-3.5 align-text-bottom text-primary" />{" "}
              <span className="font-medium text-foreground">Share</span> di browser Safari, lalu pilih{" "}
              <span className="font-medium text-foreground">Add to Home Screen</span>.
            </p>
          )}
          {deferredPrompt && (
            <div className="mt-2.5 flex items-center gap-2 max-lg:flex-wrap">
              <Button size="sm" onClick={handleInstallClick} className="h-8 gap-1.5 text-xs max-lg:h-[44px] pointer-coarse:h-[44px]">
                <Download className="h-3.5 w-3.5" />
                Install Sekarang
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleDismiss}
                className="h-8 text-xs text-muted-foreground max-lg:h-[44px] pointer-coarse:h-[44px]"
              >
                Nanti
              </Button>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Tutup banner install"
          className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground max-lg:grid max-lg:size-[44px] pointer-coarse:grid pointer-coarse:size-[44px] max-lg:shrink-0 max-lg:place-items-center pointer-coarse:place-items-center"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
