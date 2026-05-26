import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { ServiceWorkerRegistrar } from "./sw-registrar";
import { DrainControllerServer } from "./drain-controller-server";
import { BottomNav } from "@/components/nav/bottom-nav";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// metadataBase is used to resolve relative URLs in openGraph.images / twitter
// when rendered into absolute URLs. Vercel injects VERCEL_URL at deploy time;
// fall back to the dev server URL.
const metadataBaseUrl = process.env.NEXT_PUBLIC_SITE_URL
  ? process.env.NEXT_PUBLIC_SITE_URL
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(metadataBaseUrl),
  title: {
    default: "Pacekeep",
    template: "%s | Pacekeep",
  },
  description: "Phone-first target tracker for small teams.",
  applicationName: "Pacekeep",
  manifest: "/manifest.json",
  // Internal invite-only tool — don't index.
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  appleWebApp: {
    capable: true,
    title: "Pacekeep",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
  openGraph: {
    type: "website",
    title: "Pacekeep",
    description: "Phone-first target tracker for small teams.",
    siteName: "Pacekeep",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Pacekeep" }],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#2E7D45",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-[#2E7D45] focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          Skip to main content
        </a>
        <Providers>
          {children}
          <BottomNav />
        </Providers>
        <ServiceWorkerRegistrar />
        {/* Drains pending offline mutations on mount + every online event.
            Renders nothing; pulls the active session server-side. */}
        <DrainControllerServer />
      </body>
    </html>
  );
}
