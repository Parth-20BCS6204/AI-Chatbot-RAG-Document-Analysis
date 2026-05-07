import type { Metadata } from "next";

import "@/app/globals.css";

export const metadata: Metadata = {
  title: "RAG Studio",
  description: "High-performance RAG workspace built with Next.js, Supabase, and OpenAI."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background text-foreground antialiased">
        {children}
      </body>
    </html>
  );
}
