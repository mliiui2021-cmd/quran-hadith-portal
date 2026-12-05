import type { Metadata, Viewport } from "next";
import { Literata, Amiri, Amiri_Quran, Noto_Nastaliq_Urdu } from "next/font/google";
import "./globals.css";

// Self-hosted faces (no third-party font requests at run time).
// English reads in Literata, a book face made for long reading; the
// ayahs are set in Amiri Quran, which carries the Qur'anic marks; hadith
// Arabic in Amiri; Urdu in Nastaliq, as Tafheem-ul-Quran itself is
// printed. The Arabic-script faces are large files, so they are not
// preloaded: a phone downloads them only when Arabic or Urdu text is on
// screen.
const literata = Literata({ subsets: ["latin", "latin-ext"], variable: "--font-en", display: "swap" });
const amiri = Amiri({ weight: ["400", "700"], subsets: ["arabic"], variable: "--font-ar", display: "swap", preload: false });
const amiriQuran = Amiri_Quran({ weight: "400", subsets: ["arabic"], variable: "--font-quran", display: "swap", preload: false });
const nastaliq = Noto_Nastaliq_Urdu({ subsets: ["arabic"], variable: "--font-ur", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "Quran & Hadith Portal",
  description:
    "Ask a question and read the answer from Tafheem-ul-Quran and Al-Jami' al-Kamil together, in Arabic, English and Urdu, with every point cited.",
  openGraph: {
    title: "Quran & Hadith Portal",
    description:
      "Answers from Tafheem-ul-Quran and Al-Jami' al-Kamil together, in Arabic, English and Urdu, with every point cited.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#123b2e" },
    { media: "(prefers-color-scheme: dark)", color: "#12291f" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${literata.variable} ${amiri.variable} ${amiriQuran.variable} ${nastaliq.variable}`}>
      <body>{children}</body>
    </html>
  );
}
