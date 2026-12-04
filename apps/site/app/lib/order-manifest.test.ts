import { describe, expect, it } from 'vitest';

import { buildOrderManifest, manifestHref } from './order-manifest.js';

describe('order manifest', () => {
  it('installs an app that opens the same order', () => {
    expect(buildOrderManifest('tok', 'ar')).toMatchObject({
      start_url: '/o/tok?lang=ar',
      display: 'standalone',
      scope: '/o/',
    });
    expect(buildOrderManifest('tok', null).start_url).toBe('/o/tok');
  });

  it('is linked from the order page only', () => {
    expect(manifestHref('/o/tok', 'en')).toBe('/o/tok/manifest.webmanifest?lang=en');
    expect(manifestHref('/en/plans', 'en')).toBe('/site.webmanifest');
  });
});
