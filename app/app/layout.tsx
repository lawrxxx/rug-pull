import type { Metadata, Viewport } from "next";
import "./globals.css";
import Providers from "./providers";
import { SITE_URL } from "@/lib/config";

const title = "RUG PULL: find the dev before they rug you";
const description = "One of your friends is the dev. Find them before they rug you. A social deduction game on Solana, powered by MagicBlock.";

export const metadata: Metadata = {
  metadataBase: SITE_URL ? new URL(SITE_URL) : process.env.VERCEL_URL ? new URL(`https://${process.env.VERCEL_URL}`) : undefined,
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "Rug Pull" },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = { themeColor: "#07060b", width: "device-width", initialScale: 1, maximumScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
