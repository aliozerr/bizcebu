import type { Metadata, Viewport } from "next";
import { Playfair_Display, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/next";
import { Toaster } from "sonner";
import "./globals.css";

const displayFont = Playfair_Display({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin", "latin-ext"],
  variable: "--font-playfair",
  display: "swap",
  adjustFontFallback: false,
});

const bodyFont = Plus_Jakarta_Sans({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin", "latin-ext"],
  variable: "--font-jakarta",
  display: "swap",
  adjustFontFallback: false,
});

const title = "Bizce Bu — Bu Gece Ne İzlesek?";
const description =
  "Bu akşam ne izleyelim? İkimizin de izleyeceği bir şey seçelim. Kayıt gerekmiyor.";

export const metadata: Metadata = {
  metadataBase: new URL("https://bizcebu.app"),
  applicationName: "Bizce Bu",
  title,
  description,
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    locale: "tr_TR",
    siteName: "Bizce Bu",
    title,
    description,
  },
};

export const viewport: Viewport = {
  themeColor: "#321621",
  colorScheme: "dark",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={`${displayFont.variable} ${bodyFont.variable}`}>
      <body>
        {children}
        <Toaster theme="dark" position="bottom-center" />
        <Analytics />
      </body>
    </html>
  );
}
