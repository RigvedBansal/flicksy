import type { Metadata, Viewport } from "next";
import { Bodoni_Moda, Bricolage_Grotesque, JetBrains_Mono } from "next/font/google";
import "./globals.css";

// Self-hosted at build time by next/font: no request to Google from the visitor's browser.
const display = Bodoni_Moda({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-display" });
const ui = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-ui" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

const origin = process.env.FLICKSY_PUBLIC_ORIGIN || "https://flicksy-wheat.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(origin),
  title: "Flicksy · Pick tonight's movie together",
  description:
    "Send one link. Everyone votes on the same ten films on their own phone. Flicksy finds the one nobody vetoed. No signup, no app.",
  referrer: "no-referrer",
  openGraph: {
    title: "Flicksy · Pick tonight's movie together",
    description: "Ten quick votes on your phone. No signup, no app.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Flicksy: five friends, ten films, one pick" }],
    type: "website",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0e0e10",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${ui.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
