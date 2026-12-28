import type { MetadataRoute } from 'next';

// Sentai Studio web app manifest for installable PWA support.
export const dynamic = 'force-static';
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Sentai Studio', short_name: 'Sentai Studio', id: '/', start_url: '/', scope: '/', display: 'standalone', orientation: 'any',
    background_color: '#0E131B', theme_color: '#0E131B',
    icons: [
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}
