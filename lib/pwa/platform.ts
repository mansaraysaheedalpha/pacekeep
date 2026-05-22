// Platform detection for PWA install flows. Keeps the (ugly) user-agent
// sniffing in one place so the UI components stay clean.
//
// All checks are no-ops on the server — every helper returns `false` outside
// the browser. Components calling these should be client-only.

export function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof navigator !== "undefined";
}

// True for iPhone / iPod / iPad and iPadOS Safari that pretends to be a Mac.
// iPad on iOS 13+ has the same user-agent as desktop Safari unless we also
// check for touch + the platform string.
export function isIOS(): boolean {
  if (!isBrowser()) return false;
  const ua = navigator.userAgent || "";
  if (/iphone|ipod|ipad/i.test(ua)) return true;
  // iPadOS-as-Mac: Safari on Mac will set platform "MacIntel" + maxTouchPoints
  // > 1 only on iPads.
  return (
    navigator.platform === "MacIntel" &&
    (navigator as { maxTouchPoints?: number }).maxTouchPoints !== undefined &&
    ((navigator as { maxTouchPoints?: number }).maxTouchPoints ?? 0) > 1
  );
}

export function isIOSSafari(): boolean {
  if (!isIOS()) return false;
  const ua = navigator.userAgent || "";
  // Chrome on iOS includes "CriOS"; Firefox on iOS includes "FxiOS". Both still
  // use WebKit underneath but they don't expose the share-to-home-screen menu
  // the same way pure Safari does. We still show the iOS instructions for
  // them — better to over-instruct than to silently exclude.
  return !/CriOS|FxiOS|EdgiOS/i.test(ua);
}

export function isStandalone(): boolean {
  if (!isBrowser()) return false;
  // Chrome / Android: display-mode media query.
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  // iOS Safari: legacy navigator.standalone.
  return (
    (navigator as { standalone?: boolean }).standalone === true
  );
}

// True if the browser exposes the beforeinstallprompt API (Chrome/Edge/Android).
// Doesn't tell us whether an install is *currently* possible — that requires
// catching the actual event. Use as a precondition for the install button.
export function supportsBeforeInstallPrompt(): boolean {
  if (!isBrowser()) return false;
  return "onbeforeinstallprompt" in window;
}

// Minimal interface for the event Chrome fires. Not in lib.dom yet.
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}
