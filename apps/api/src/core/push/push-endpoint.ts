const EXACT_HOSTS = ['fcm.googleapis.com'];
const HOST_SUFFIXES = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];

/**
 * The server POSTs to this address, so only the known push services are allowed (SSRF guard). The
 * address must already be in canonical form: the sending library parses URLs differently from
 * `new URL`, and both must see the same host.
 */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.href === endpoint &&
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    (EXACT_HOSTS.includes(url.hostname) ||
      HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix)))
  );
}
