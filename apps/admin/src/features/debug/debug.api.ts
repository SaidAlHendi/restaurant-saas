import { baseApi } from '../../app/api/base-api.js';

export const debugApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    /** Always answers 500: the API throws on purpose so the error shows up in Sentry. */
    triggerSentryTest: builder.mutation<unknown, undefined>({
      query: () => ({ url: '/v1/admin/debug/sentry-test', method: 'POST' }),
    }),
  }),
});

export const { useTriggerSentryTestMutation } = debugApi;
