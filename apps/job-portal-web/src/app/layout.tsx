import type { Metadata } from 'next';
import { Inter, Source_Serif_4 } from 'next/font/google';
import './globals.css';

// Headline and body type, the same as the recruiter app.
const sans = Inter({ subsets: ['latin'], display: 'swap' });
const headline = Source_Serif_4({
  subsets: ['latin'],
  variable: '--font-headline',
  style: ['normal', 'italic'],
  axes: ['opsz'],
  display: 'swap',
});

export const metadata: Metadata = {
  // IATS-246: the public portal carries the Insyght name; pages set their own titles.
  title: 'Insyght',
  description: 'Apply for jobs with staffing firms that use Insyght.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${sans.className} ${headline.variable} min-h-dvh`}>{children}</body>
    </html>
  );
}
