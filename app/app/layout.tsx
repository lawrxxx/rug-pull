import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], weight: ["800"], variable: "--font-brand" });
import Providers from "./providers";
import { SITE_URL } from "@/lib/config";

const title = "RUG PULL: find the dev before they rug you";
const description = "One of your friends is the dev. Find them before they rug you. A social deduction game on Solana, powered by MagicBlock.";

export const metadata: Metadata = {
  // Prefer the stable production domain so link previews never point at a
  // (password-protected) per-deployment URL.
  metadataBase: SITE_URL
    ? new URL(SITE_URL)
    : process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
      : process.env.VERCEL_URL
        ? new URL(`https://${process.env.VERCEL_URL}`)
        : undefined,
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "Rug Pull" },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = { themeColor: "#07060b", width: "device-width", initialScale: 1, maximumScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={display.variable}>
      <body className="min-h-dvh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
