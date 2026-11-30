// The layout wraps every page: it sets the fonts, the page title and the top
// navigation bar. Each page's content is inserted where {children} is.
import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import Link from "next/link";
import "./globals.css";

// next/font downloads the fonts at build time and serves them from this site.
const sans = IBM_Plex_Sans({ variable: "--font-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const mono = IBM_Plex_Mono({ variable: "--font-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Coding Accuracy Lab",
  description: "How often does an LLM assign the right ICD-10-CM code? Measured against a hand-labeled answer key.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${mono.variable}`}>
        <header className="topbar">
          <div className="container">
            <Link href="/" className="brand">Coding Accuracy Lab</Link>
            <nav className="nav">
              <Link href="/">Overview</Link>
              <Link href="/notes">Notes</Link>
              <Link href="/method">Method</Link>
            </nav>
          </div>
        </header>
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
