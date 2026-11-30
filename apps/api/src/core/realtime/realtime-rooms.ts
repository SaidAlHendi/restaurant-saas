/** Realtime namespace shared by the gateway, the outbox publisher and kicks. */
export const REALTIME_NAMESPACE = '/rt';

export function branchRoom(branchId: string): string {
  return `branch:${branchId}`;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function orgRoom(orgId: string): string {
  return `org:${orgId}`;
}

/** Customer Ready screen of a branch: sockets that proved the secret display address, nothing else. */
export function displayRoom(branchId: string): string {
  return `display:${branchId}`;
}
