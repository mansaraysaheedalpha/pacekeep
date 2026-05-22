"use client";

import { useEffect, useState } from "react";
import { Download, Share } from "lucide-react";

import {
  isIOSSafari,
  isStandalone,
  supportsBeforeInstallPrompt,
  type BeforeInstallPromptEvent,
} from "@/lib/pwa/platform";

// Surfaces an install path on the Profile screen. Three states:
//   1) standalone: render nothing (the app is already installed).
//   2) iOS Safari: show static "Add to Home Screen" instructions.
//   3) Chrome/Edge/Android: show "Install Pacekeep" button, enabled only
//      after we've caught a beforeinstallprompt event.
//
// On platforms that match none of (1)/(2)/(3) (e.g. desktop Firefox), render
// nothing — Firefox has no install affordance for our PWA.
export function InstallPrompt() {
  const [mounted, setMounted] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [ios, setIOS] = useState(false);
  const [beforePrompt, setBeforePrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setMounted(true);
    setStandalone(isStandalone());
    setIOS(isIOSSafari());
    if (!supportsBeforeInstallPrompt()) return;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setBeforePrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setBeforePrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // SSR-render nothing so we don't paint a flash of the "Install" UI on
  // devices where it shouldn't appear.
  if (!mounted) return null;
  if (standalone || installed) return null;

  if (ios) return <IOSInstructions />;
  if (beforePrompt) return <ChromeInstall promptEvent={beforePrompt} onPrompted={() => setBeforePrompt(null)} />;
  // Browser supports it but we haven't received the event yet (Chrome only
  // fires it under certain heuristics). Render nothing — better than an
  // always-grey-disabled button.
  return null;
}

function ChromeInstall({
  promptEvent,
  onPrompted,
}: {
  promptEvent: BeforeInstallPromptEvent;
  onPrompted: () => void;
}) {
  async function onClick() {
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } finally {
      // beforeinstallprompt is single-use per spec — clear regardless of
      // user choice. If they dismissed, Chrome will fire it again later.
      onPrompted();
    }
  }
  return (
    <section className="mx-5 mt-5 rounded-2xl border border-[#2E7D45]/30 bg-[#2E7D45]/5 p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#2E7D45] text-white">
          <Download className="h-5 w-5" aria-hidden />
        </div>
        <div className="flex-1">
          <p className="text-sm font-semibold text-gray-900">Install Pacekeep</p>
          <p className="mt-0.5 text-xs text-gray-600">
            Add the app to your home screen for the fastest experience.
          </p>
          <button
            type="button"
            onClick={onClick}
            className="mt-3 inline-flex h-9 items-center rounded-md bg-[#2E7D45] px-3 text-sm font-medium text-white hover:bg-[#266b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D45] focus-visible:ring-offset-2"
          >
            Install
          </button>
        </div>
      </div>
    </section>
  );
}

function IOSInstructions() {
  return (
    <section className="mx-5 mt-5 rounded-2xl border border-gray-200 bg-white p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-700">
          <Share className="h-5 w-5" aria-hidden />
        </div>
        <div className="flex-1">
          <p className="text-sm font-semibold text-gray-900">
            Install Pacekeep on iOS
          </p>
          <p className="mt-0.5 text-xs text-gray-600">
            Tap the Share button in Safari, then{" "}
            <span className="font-medium text-gray-800">
              Add to Home Screen
            </span>
            . Push notifications only work after install.
          </p>
        </div>
      </div>
    </section>
  );
}
