import { useState } from 'react';

import { useAppSelector } from '../../app/hooks.js';
import { selectAdmin } from '../session/session.selectors.js';
import { useTriggerSentryTestMutation } from './debug.api.js';

export function useSentryTestPage() {
  const admin = useAppSelector(selectAdmin);
  const [crash, setCrash] = useState(false);
  const [apiDone, setApiDone] = useState(false);
  const [trigger, { isLoading }] = useTriggerSentryTestMutation();

  return {
    allowed: admin?.role === 'super',
    crash,
    apiDone,
    isLoading,
    throwFrontendError: () => {
      setCrash(true);
    },
    triggerApiError: () => {
      void trigger(undefined).finally(() => {
        setApiDone(true);
      });
    },
  };
}
