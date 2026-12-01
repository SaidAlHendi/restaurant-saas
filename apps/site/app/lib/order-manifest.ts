import type { LandingLocale } from './locale.js';

/**
 * One manifest per order, so "Add to Home Screen" on an iPhone gives an app that opens this order
 * (iOS allows push only from such an app).
 */
export function buildOrderManifest(token: string, locale: LandingLocale | null) {
  const page = `/o/${token}`;
  return {
    id: page,
    name: 'Sahtain',
    short_name: 'Sahtain',
    start_url: locale === null ? page : `${page}?lang=${locale}`,
    scope: '/o/',
    display: 'standalone',
    background_color: '#f3ecdf',
    theme_color: '#f3ecdf',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}

/** The manifest for a page: an order page has its own, every other page the site's. */
export function manifestHref(pathname: string, locale: LandingLocale): string {
  const token = /^\/o\/([^/]+)\/?$/.exec(pathname)?.[1];
  return token ? `/o/${token}/manifest.webmanifest?lang=${locale}` : '/site.webmanifest';
}
