import { lazy } from 'react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';

import { App } from '../App.js';
import { RouteErrorFallback } from './RouteErrorFallback.js';
import { GuestLayout } from '../areas/auth/GuestLayout.js';
import { LandingRedirect } from '../features/session/LandingRedirect.js';
import { RequireAuth } from '../features/session/RequireAuth.js';
import { AppShellLayout } from '../features/shell/AppShellLayout.js';

const LoginPage = lazy(() => import('../areas/auth/LoginPage.js'));
const SignupPage = lazy(() => import('../areas/auth/SignupPage.js'));
const AcceptInvitePage = lazy(() => import('../features/auth/pages/AcceptInvitePage.js'));
const DashboardArea = lazy(() => import('../areas/dashboard/DashboardArea.js'));
const PosArea = lazy(() => import('../areas/pos/PosArea.js'));
const KdsArea = lazy(() => import('../areas/kds/KdsArea.js'));
const DisplayPage = lazy(() => import('../areas/display/DisplayPage.js'));
const NotFoundPage = lazy(() => import('../areas/not-found/NotFoundPage.js'));
const AdminArea = lazy(() => import('../areas/admin/AdminArea.js'));

const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '/dev/ui',
        HydrateFallback: () => null,
        lazy: async () => ({ Component: (await import('../areas/dev-ui/DevUiPage.js')).default }),
      },
    ]
  : [];

export const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: <App />,
    errorElement: <RouteErrorFallback />,
    children: [
      { index: true, element: <LandingRedirect /> },
      {
        element: <GuestLayout />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'signup', element: <SignupPage /> },
          { path: 'invite/:token', element: <AcceptInvitePage /> },
        ],
      },
      { path: 'display/:token', element: <DisplayPage /> },
      { path: 'auth/*', element: <Navigate to="/login" replace /> },
      {
        element: (
          <RequireAuth>
            <AppShellLayout />
          </RequireAuth>
        ),
        children: [
          { path: 'dashboard/*', element: <DashboardArea /> },
          { path: 'pos/*', element: <PosArea /> },
          { path: 'kds/*', element: <KdsArea /> },
        ],
      },
      {
        path: 'admin/*',
        element: (
          <RequireAuth>
            <AdminArea />
          </RequireAuth>
        ),
      },
      // Unknown URLs (e.g. /menu/products) get a friendly 404 page instead of a blank screen.
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  ...devRoutes,
];

export const router = createBrowserRouter(appRoutes);
