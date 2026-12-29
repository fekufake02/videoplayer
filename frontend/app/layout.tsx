import type { Metadata } from 'next';

import './globals.css';
import { AuthProvider } from '../context/AuthContext';
import { UploadProvider } from '../context/UploadContext';
import { PipProvider } from '../context/PipContext';
import { PrivacyOverlay, ProtectedContentWrapper } from '../components/PrivacyOverlay';
import { DecoyInterfaceWrapper } from '../components/DecoyInterfaceWrapper';
import { UploadDock } from '../components/UploadDock';
import { UploadModal } from '../components/UploadModal';

export const metadata: Metadata = {
  title: 'My Vault - Media & Video Player',
  description: 'An elegant, private video vault and streaming player with Backblaze B2 and Google Drive integration.',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon.png', type: 'image/png' },
    ],
    apple: [
      { url: '/icon.png', type: 'image/png' },
    ],
  },
  openGraph: {
    title: 'My Vault - Media & Video Player',
    description: 'An elegant, private video vault and streaming player with Backblaze B2 and Google Drive integration.',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export const dynamic = 'force-dynamic';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="bg-background text-text-primary min-h-screen flex flex-col selection:bg-accent/30 selection:text-white antialiased">
        <AuthProvider>
          <PipProvider>
            <UploadProvider>
              <PrivacyOverlay />
              <DecoyInterfaceWrapper />
              <ProtectedContentWrapper>
                {children}
                <div id="player-sheet-root" />
                <UploadDock />
                <UploadModal />
              </ProtectedContentWrapper>
            </UploadProvider>
          </PipProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
