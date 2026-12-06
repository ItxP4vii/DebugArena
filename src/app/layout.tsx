import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DebugArena — College Debugging Challenge",
  description:
    "Live competitive debugging platform with server-authoritative timers and anti-cheat proctoring.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f4f8ff] font-sans text-slate-900 antialiased selection:bg-sky-200 selection:text-blue-900">
        {children}
      </body>
    </html>
  );
}
