import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import LayoutWrapper from "@/components/LayoutWrapper"; // Adjust path if necessary

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "PakCut - AI Video Editor",
  description: "Automated AI-Powered Video Editing Tool for Desi Content Creators",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="scroll-smooth">
      <body className={`${inter.className} bg-black text-white antialiased flex flex-col min-h-screen`}>
        <LayoutWrapper>{children}</LayoutWrapper>
      </body>
    </html>
  );
}