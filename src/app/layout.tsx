import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

// Inter, exposed as the --font-sans CSS variable that Tailwind's font-sans uses (see globals.css).
const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: { default: "Ledgerwise · AI sales assistant", template: "%s · Ledgerwise" },
  description: "The Ledgerwise team's AI sales assistant.",
  robots: { index: false, follow: false }, // a private team tool
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster theme="light" position="top-right" />
      </body>
    </html>
  );
}
