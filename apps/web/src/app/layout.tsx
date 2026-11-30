import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "katex/dist/katex.min.css";
import { AuthProvider } from "@/lib/auth";
import AppShell from "@/components/Navbar";
import FloatingContestTimer from "@/components/FloatingContestTimer";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono-code",
  display: "swap",
});

export const metadata: Metadata = {
  title: "FCPC Judge — Competitive Programming Trainer",
  description:
    "Hệ thống luyện tập Competitive Programming cá nhân & đội tuyển ICPC: nộp bài trực tiếp qua VJudge API, phân tích điểm yếu, Daily Goal phạt cộng dồn, Contest Calendar & Virtual Arena.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" data-theme="dark" className={`${jakarta.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-dvh bg-primary text-zinc-100 font-sans">
        <AuthProvider>
          <AppShell>{children}</AppShell>
          <FloatingContestTimer />
        </AuthProvider>
      </body>
    </html>
  );
}
