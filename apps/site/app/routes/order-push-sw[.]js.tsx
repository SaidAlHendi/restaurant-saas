import source from '../features/order-status/push-service-worker.js?raw';

/** A route rather than a public file: the browser must check for a new version every time. */
export function loader() {
  return new Response(source, {
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
}
