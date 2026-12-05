import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Quran & Hadith Portal — Tafheem and Jami ul Kamil",
  description:
    "Fetch ahadith from Al-Jami' al-Kamil by number or topic, with Urdu translation on demand. Text via jami-al-kamil.com.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&family=Noto+Nastaliq+Urdu:wght@400;600&family=Lora:ital,wght@0,400;0,600;1,400&family=Inter:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
