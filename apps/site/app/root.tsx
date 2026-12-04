import '@app/ui/globals.css';
import './features/landing/landing.css';

import type { ReactNode } from 'react';
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useRouteLoaderData,
} from 'react-router';

import { NotFoundPage } from './features/landing/components/NotFoundPage.js';
import { getSocialLinks, getWhatsappNumber } from './lib/env.server.js';
import { isLandingLocale, negotiateLocale } from './lib/locale.js';
import { manifestHref } from './lib/order-manifest.js';
import type { RootLoaderData } from './lib/root-data.js';

export const links = () => [
  { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
  { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
];

export function loader({ request }: { request: Request }) {
  const url = new URL(request.url);
  const segment = url.pathname.split('/').filter(Boolean)[0];
  // `/o/:token` has no language in its path: it follows the phone, or the `?lang=` switch.
  const asked = url.searchParams.get('lang');
  const locale =
    segment === 'o'
      ? isLandingLocale(asked)
        ? asked
        : negotiateLocale(request.headers.get('accept-language'))
      : segment === 'ar' || segment === 'en'
        ? segment
        : 'en';
  return {
    locale,
    dir: locale === 'ar' ? 'rtl' : 'ltr',
    whatsappNumber: getWhatsappNumber(),
    social: getSocialLinks(),
  } satisfies RootLoaderData;
}

export function Layout({ children }: { children: ReactNode }) {
  const data = useRouteLoaderData<RootLoaderData>('root');
  const locale = data?.locale ?? 'en';
  const dir = data?.dir ?? 'ltr';
  const { pathname } = useLocation();

  return (
    <html lang={locale} dir={dir} data-theme="cupcake">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
        <link rel="manifest" href={manifestHref(pathname, locale === 'ar' ? 'ar' : 'en')} />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: { error: unknown }) {
  const { pathname } = useLocation();
  if (isRouteErrorResponse(error) && error.status === 404) {
    const ar = pathname.split('/').filter(Boolean)[0] === 'ar';
    return <NotFoundPage locale={ar ? 'ar' : 'en'} />;
  }
  let message = 'Unexpected error';
  if (isRouteErrorResponse(error)) {
    message = error.statusText || message;
  } else if (error instanceof Error) {
    message = error.message;
  }
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Error</h1>
      <p className="text-muted-foreground">{message}</p>
    </main>
  );
}
