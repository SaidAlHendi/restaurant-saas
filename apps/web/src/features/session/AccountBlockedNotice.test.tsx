import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../locales/en.json';
import ar from '../../locales/ar.json';
import { createInstance } from 'i18next';

import { AccountBlockedNotice } from './AccountBlockedNotice.js';

function renderNotice(lng: 'en' | 'ar', reason: 'suspended' | 'cancelled', onLogout = vi.fn()) {
  const i18n = createInstance();
  void i18n.init({
    lng,
    resources: { en: { translation: en }, ar: { translation: ar } },
    interpolation: { escapeValue: false },
  });
  render(
    <I18nextProvider i18n={i18n}>
      <AccountBlockedNotice reason={reason} onLogout={onLogout} isLoggingOut={false} />
    </I18nextProvider>,
  );
  return onLogout;
}

describe('AccountBlockedNotice', () => {
  afterEach(cleanup);

  it('tells staff the account is suspended and offers sign out', () => {
    const onLogout = renderNotice('en', 'suspended');
    expect(screen.getByRole('alert')).toHaveTextContent('This account is suspended');
    expect(screen.getByRole('alert')).toHaveTextContent('contact support');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it('has Arabic text for both reasons', () => {
    renderNotice('ar', 'suspended');
    expect(screen.getByRole('alert')).toHaveTextContent('هذا الحساب معلّق');
    cleanup();
    renderNotice('ar', 'cancelled');
    expect(screen.getByRole('alert')).toHaveTextContent('هذا الحساب ملغى');
  });
});
