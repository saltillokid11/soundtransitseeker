import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sound Transit Seeker — Whidbey ↔ Seattle Live Commuter",
  description:
    "Live multimodal commuter planner for Whidbey Island and Seattle: Island Transit Route 1, Clinton–Mukilteo Ferry, Sounder N Line, and CT 117 + Link.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "TransitSeeker",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#08121e",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#08121e] text-slate-100 antialiased selection:bg-teal-500/30">
        {children}
      </body>
    </html>
  );
}
