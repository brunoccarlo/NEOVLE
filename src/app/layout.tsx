import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/common/Toast";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NEOVLE — Lenticular Video & Image Production",
  description:
    "NEOVLE: Professional lenticular video production pipeline. Interlace, calibrate, and export dynamic lenticular content for displays with lenticular film overlay.",
  keywords: [
    "lenticular",
    "video",
    "interlacing",
    "lenticular display",
    "merchandising",
    "out-of-home",
    "WebGL",
    "calibration",
    "NEOVLE",
  ],
};


export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <ToastProvider>
          {children}
        </ToastProvider>
      </body>
    </html>
  );
}

