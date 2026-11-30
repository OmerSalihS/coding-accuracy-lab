// The layout wraps every page: fonts, page title and a small header.
// Each page's content is inserted where {children} is.
import type { Metadata } from "next";
import { IBM_Plex_Mono, Source_Sans_3, Source_Serif_4 } from "next/font/google";
import Link from "next/link";
import "./globals.css";

// next/font downloads the fonts at build time and serves them from this site.
const serif = Source_Serif_4({ variable: "--font-serif", subsets: ["latin"], weight: ["600"] });
const sans = Source_Sans_3({ variable: "--font-sans", subsets: ["latin"], weight: ["400", "600"] });
const mono = IBM_Plex_Mono({ variable: "--font-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Coding Accuracy Lab",
  description: "How often does an LLM assign the right ICD-10-CM code? Measured against a hand-labeled answer key.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
        <header className="site-header">
          <Link href="/" className="brand">Coding Accuracy Lab</Link>
          <nav aria-label="Main">
            <Link href="/notes">Notes</Link>
            <Link href="/method">Method</Link>
            <a href="https://github.com/OmerSalihS/coding-accuracy-lab">GitHub</a>
          </nav>
        </header>
        <main className="page">{children}</main>
      </body>
    </html>
  );
}
