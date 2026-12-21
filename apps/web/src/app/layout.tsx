import type { Metadata } from 'next';
import { Instrument_Sans } from 'next/font/google';
import { Toaster } from 'sonner';
import { ThemeProvider } from '@/components/providers/theme-provider';
import { QueryProvider } from '@/components/providers/query-provider';
import './globals.css';

const sans = Instrument_Sans({ subsets: ['latin'], variable: '--font-sans', axes: ['wdth'] });

export const metadata: Metadata = {
  title: { template: '%s | VibeDistro', default: 'VibeDistro' },
  description: 'Distribuição de música da VibeDistro',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className={`${sans.variable} font-sans antialiased`}>
        <ThemeProvider attribute="class" forcedTheme="dark">
          <QueryProvider>
            {children}
            <Toaster theme="dark" position="bottom-right" />
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
