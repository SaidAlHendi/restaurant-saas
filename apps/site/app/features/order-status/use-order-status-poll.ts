import { useEffect, useRef, useState } from 'react';

import { publicOrderPayloadSchema, type PublicOrderPayload } from '@app/shared';

import { isFinalStatus } from './order-status.utils.js';

export const ORDER_POLL_MS = 5_000;
const REQUEST_TIMEOUT_MS = 10_000;

export type PollProblem = 'offline' | 'notFound' | 'unavailable' | null;

/**
 * Polls the public order endpoint every 5 seconds with the last ETag. Pauses while the tab is
 * hidden, asks again at once when it returns, and stops when nothing more can change.
 */
export function useOrderStatusPoll(input: {
  url: string;
  initialOrder: PublicOrderPayload | null;
  initialEtag: string | null;
}): { order: PublicOrderPayload | null; problem: PollProblem } {
  const { url, initialOrder, initialEtag } = input;
  const [order, setOrder] = useState(initialOrder);
  const [problem, setProblem] = useState<PollProblem>(null);
  const etagRef = useRef(initialEtag);
  const hasOrderRef = useRef(initialOrder !== null);

  const finished =
    problem === 'notFound' ||
    problem === 'unavailable' ||
    (order !== null && isFinalStatus(order.status));

  useEffect(() => {
    if (finished) {
      return;
    }
    // Aborted by the effect cleanup; a signal so that checks after an await are not narrowed away.
    const lifetime = new AbortController();
    const stopped = (): boolean => lifetime.signal.aborted;
    let timer: number | undefined;
    let request: AbortController | null = null;

    const schedule = (): void => {
      window.clearTimeout(timer);
      if (!stopped() && !document.hidden) {
        timer = window.setTimeout(() => void poll(), ORDER_POLL_MS);
      }
    };

    const poll = async (): Promise<void> => {
      window.clearTimeout(timer);
      if (stopped() || request !== null) {
        return;
      }
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => {
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
          headers: etagRef.current === null ? {} : { 'If-None-Match': etagRef.current },
        });
        if (response.status === 304) {
          setProblem(null);
        } else if (response.status === 404) {
          setProblem('notFound');
        } else if (response.status === 410) {
          setProblem('unavailable');
        } else if (response.ok) {
          const next = publicOrderPayloadSchema.parse(await response.json());
          etagRef.current = response.headers.get('etag');
          hasOrderRef.current = true;
          setOrder(next);
          setProblem(null);
        } else {
          setProblem('offline');
        }
      } catch {
        // Network failure, timeout or an unreadable body: keep what is on screen and try again.
        if (!stopped()) {
          setProblem('offline');
        }
      } finally {
        window.clearTimeout(timeout);
        request = null;
        schedule();
      }
    };

    const onVisibilityChange = (): void => {
      if (document.hidden) {
        window.clearTimeout(timer);
      } else {
        void poll();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (hasOrderRef.current) {
      schedule();
    } else if (!document.hidden) {
      void poll();
    }

    return () => {
      lifetime.abort();
      window.clearTimeout(timer);
      request?.abort();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [finished, url]);

  return { order, problem };
}
