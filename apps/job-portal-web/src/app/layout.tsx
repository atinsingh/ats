import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const sans = Inter({ subsets: ['latin'], display: 'swap' });

export const metadata: Metadata = {
  // IATS-246: the public portal carries the Insyght name; pages set their own titles.
  title: 'Insyght',
  description: 'Apply for jobs with staffing firms that use Insyght.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${sans.className} min-h-dvh`}>{children}</body>
    </html>
  );
}
