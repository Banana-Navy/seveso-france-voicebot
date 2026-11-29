import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { VoiceProvider } from "@/components/voice-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001/";
const metadataBase = new URL(siteUrl);
const publicAssetUrl = (path: string) => new URL(`${basePath}${path}`, metadataBase.origin).toString();

export const metadata: Metadata = {
  metadataBase,
  title: "SEVESO France — Voicebot de démonstration",
  description: "Un assistant vocal de démonstration pour informer et guider face aux risques industriels en France.",
  alternates: {
    canonical: siteUrl,
  },
  openGraph: {
    type: "website",
    locale: "fr_FR",
    url: siteUrl,
    title: "SEVESO France — Voicebot de démonstration",
    description: "Une voix claire pour informer et guider face aux risques industriels en France.",
    images: [
      {
        url: publicAssetUrl("/og.png"),
        width: 1733,
        height: 907,
        alt: "SEVESO France — Une voix claire, même dans l’urgence",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SEVESO France — Voicebot de démonstration",
    description: "Une voix claire pour informer et guider face aux risques industriels en France.",
    images: [publicAssetUrl("/og.png")],
  },
  icons: {
    icon: `${basePath}/favicon.svg`,
    shortcut: `${basePath}/favicon.svg`,
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <VoiceProvider>{children}</VoiceProvider>
      </body>
    </html>
  );
}
