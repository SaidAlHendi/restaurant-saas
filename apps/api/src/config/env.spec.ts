import { loadEnv, resetEnvCacheForTests } from './env';

describe('loadEnv', () => {
  const base = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://app_user:app_user_dev@localhost:5432/restaurant_saas_test',
    DATABASE_MIGRATION_URL:
      'postgresql://app_owner:app_owner_dev@localhost:5432/restaurant_saas_test',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-jwt-access-secret-min-32-chars!!',
    JWT_ADMIN_SECRET: 'test-jwt-admin-secret-min-32-chars-long',
    DATABASE_ADMIN_URL: 'postgresql://app_admin:app_admin_dev@localhost:5432/restaurant_saas_test',
  } as const;

  afterEach(() => {
    resetEnvCacheForTests();
  });

  it('does not require DATABASE_WORKER_URL when APP_ROLE is api', () => {
    resetEnvCacheForTests();
    const env = loadEnv({
      ...base,
      APP_ROLE: 'api',
      DATABASE_WORKER_URL: undefined,
    });
    expect(env.APP_ROLE).toBe('api');
    expect(env.DATABASE_WORKER_URL).toBeUndefined();
  });

  it('requires DATABASE_WORKER_URL when APP_ROLE is worker', () => {
    resetEnvCacheForTests();
    expect(() =>
      loadEnv({
        ...base,
        APP_ROLE: 'worker',
        DATABASE_WORKER_URL: undefined,
      }),
    ).toThrow(/DATABASE_WORKER_URL/);
  });

  it('requires CORS_ORIGINS for the API in production', () => {
    resetEnvCacheForTests();
    expect(() =>
      loadEnv({ ...base, NODE_ENV: 'production', APP_ROLE: 'api', CORS_ORIGINS: undefined }),
    ).toThrow(/CORS_ORIGINS/);
    resetEnvCacheForTests();
    const env = loadEnv({
      ...base,
      NODE_ENV: 'production',
      APP_ROLE: 'api',
      CORS_ORIGINS: 'https://app.example.com',
    });
    expect(env.CORS_ORIGINS).toBe('https://app.example.com');
  });

  it('keeps push off without VAPID keys, and rejects a half-configured pair', () => {
    resetEnvCacheForTests();
    const blank = { VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '' };
    expect(() =>
      loadEnv({ ...base, APP_ROLE: 'api', ...blank, VAPID_SUBJECT: 'mailto:a@example.com' }),
    ).not.toThrow();
    resetEnvCacheForTests();
    expect(() =>
      loadEnv({ ...base, APP_ROLE: 'api', ...blank, VAPID_PUBLIC_KEY: 'a'.repeat(87) }),
    ).toThrow(/VAPID_PRIVATE_KEY/);
  });

  it('requires admin settings for the API and rejects a shared admin secret', () => {
    resetEnvCacheForTests();
    expect(() =>
      loadEnv({ ...base, APP_ROLE: 'api', DATABASE_ADMIN_URL: undefined }),
    ).toThrow(/DATABASE_ADMIN_URL/);
    resetEnvCacheForTests();
    expect(() =>
      loadEnv({ ...base, APP_ROLE: 'api', JWT_ADMIN_SECRET: undefined }),
    ).toThrow(/JWT_ADMIN_SECRET/);
    resetEnvCacheForTests();
    expect(() =>
      loadEnv({ ...base, APP_ROLE: 'api', JWT_ADMIN_SECRET: base.JWT_ACCESS_SECRET }),
    ).toThrow(/must differ/);
    resetEnvCacheForTests();
    expect(
      loadEnv({
        ...base,
        APP_ROLE: 'worker',
        DATABASE_WORKER_URL: 'postgresql://app_worker:x@localhost:5432/db',
        DATABASE_ADMIN_URL: undefined,
        JWT_ADMIN_SECRET: undefined,
      }).APP_ROLE,
    ).toBe('worker');
  });
});
