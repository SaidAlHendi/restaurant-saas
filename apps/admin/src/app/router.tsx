import { lazy } from 'react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';

import { App } from '../App.js';
import { RouteErrorFallback } from './RouteErrorFallback.js';
import { GuestLayout } from '../features/auth/GuestLayout.js';
import { RequireAdmin } from '../features/session/RequireAdmin.js';
import { AdminShellLayout } from '../features/shell/AdminShellLayout.js';

const LoginPage = lazy(() => import('../features/auth/LoginPage.js'));
const OverviewPage = lazy(() => import('../features/overview/OverviewPage.js'));
const RestaurantsPage = lazy(() => import('../features/restaurants/RestaurantsPage.js'));
const RestaurantDetailPage = lazy(() => import('../features/restaurants/RestaurantDetailPage.js'));
const UsersPage = lazy(() => import('../features/users/UsersPage.js'));
const SubscriptionsPage = lazy(() => import('../features/subscriptions/SubscriptionsPage.js'));
const PlansPage = lazy(() => import('../features/plans/PlansPage.js'));
const AuditPage = lazy(() => import('../features/audit/AuditPage.js'));
const SentryTestPage = lazy(() => import('../features/debug/SentryTestPage.js'));
const ComingSoonPage = lazy(() => import('../features/placeholders/ComingSoonPage.js'));

export const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: <App />,
    errorElement: <RouteErrorFallback />,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      {
        element: <GuestLayout />,
        children: [{ path: 'login', element: <LoginPage /> }],
      },
      {
        // Route protection: RequireAdmin waits for the session bootstrap, then sends
        // anyone without a valid admin session to /login.
        element: (
          <RequireAdmin>
            <AdminShellLayout />
          </RequireAdmin>
        ),
        children: [
          { path: 'dashboard', element: <OverviewPage /> },
          { path: 'restaurants', element: <RestaurantsPage /> },
          { path: 'restaurants/:id', element: <RestaurantDetailPage /> },
          { path: 'users', element: <UsersPage /> },
          { path: 'subscriptions', element: <SubscriptionsPage /> },
          { path: 'plans', element: <PlansPage /> },
          { path: 'audit', element: <AuditPage /> },
          { path: 'debug/sentry', element: <SentryTestPage /> },
          { path: 'coming-soon/:section', element: <ComingSoonPage /> },
        ],
      },
      { path: '*', element: <Navigate to="/dashboard" replace /> },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
