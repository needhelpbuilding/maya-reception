import type { Metadata } from 'next';
import { Cinzel, Montserrat, Montserrat_Alternates } from 'next/font/google';
import { Suspense } from 'react';
import ReceptionGate from '@/components/auth/ReceptionGate';
import Shell from '@/components/shell/Shell';
import { HospitalProvider } from '@/lib/HospitalContext';
import './globals.css';

const cinzel = Cinzel({ subsets: ['latin'], weight: '400', variable: '--font-cinzel', display: 'swap' });
const montserrat = Montserrat({ subsets: ['latin'], weight: '500', variable: '--font-montserrat', display: 'swap' });
const montserratAlt = Montserrat_Alternates({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-montserrat-alt',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Reception | Maya Hospital',
  description: 'Reception desk for Maya Hospital: appointments, doctors, patients, admissions, billing and patient messages.',
  robots: { index: false, follow: false },
  icons: {
    icon: '/favicon.png',
    apple: '/apple-touch-icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${cinzel.variable} ${montserrat.variable} ${montserratAlt.variable}`}>
      <body>
        {/* Nothing below the gate renders, or loads data, until the user has
            signed in with a password and an authenticator code. */}
        <ReceptionGate>
          <HospitalProvider>
            <Shell>
              <Suspense>{children}</Suspense>
            </Shell>
          </HospitalProvider>
        </ReceptionGate>
      </body>
    </html>
  );
}
