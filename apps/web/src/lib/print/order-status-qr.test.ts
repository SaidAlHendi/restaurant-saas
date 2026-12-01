import { afterEach, describe, expect, it, vi } from 'vitest';

import { qrCodeToDataUrl } from '../qr-code-data-url.js';

import { orderStatusQrDataUrl } from './order-status-qr.js';

vi.mock('../qr-code-data-url.js', () => ({ qrCodeToDataUrl: vi.fn() }));

const draw = vi.mocked(qrCodeToDataUrl);

describe('orderStatusQrDataUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    draw.mockReset();
  });

  it('encodes the status page of the configured public site', async () => {
    vi.stubEnv('VITE_PUBLIC_SITE_URL', 'https://menu.example.com/');
    draw.mockResolvedValue('data:qr');
    await expect(orderStatusQrDataUrl('abc_DEF-123', true)).resolves.toBe('data:qr');
    expect(draw).toHaveBeenCalledWith('https://menu.example.com/o/abc_DEF-123', 256);
  });

  it('gives none without the plan feature or without a token', async () => {
    await expect(orderStatusQrDataUrl('abc', false)).resolves.toBeNull();
    await expect(orderStatusQrDataUrl(null, true)).resolves.toBeNull();
    expect(draw).not.toHaveBeenCalled();
  });

  it('gives none when drawing fails, so the receipt still prints', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    draw.mockRejectedValue(new Error('canvas'));
    await expect(orderStatusQrDataUrl('abc', true)).resolves.toBeNull();
  });
});
