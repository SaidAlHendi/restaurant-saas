import { t, assert, expectStatus, skip } from '../lib/runner.mjs';
import { Client } from '../lib/http.mjs';
import { socketsAvailable, openSocket } from '../lib/socket.mjs';
import { orderBody, createOrder, setStatus } from '../lib/helpers.mjs';

// The customer "Ready" screen has no account: its secret address is the credential. It must get a push
// (no polling), see nothing but "refetch", and lose its connection when the address is rotated.
const F = 'Ready screen: live without polling';
const item = (productId) => ({ productId, quantity: 1, modifierIds: [] });
const need = () => { if (!socketsAvailable()) skip('socket.io-client not found (run pnpm install)'); };
const displaySocket = (displayToken) => openSocket(null, null, { displayToken });

t('Customer', F, 'A wrong address cannot open the live connection', async () => {
  need();
  let failed = false;
  try { (await displaySocket('x'.repeat(40))).close(); } catch { failed = true; }
  assert.ok(failed, 'a socket with a made-up display address was accepted');
});

t('Customer', F, 'The secret address opens the live connection and a ready order is pushed', async (ctx) => {
  need();
  expectStatus(await ctx.owner.patch(`/v1/branches/${ctx.branchId}`, { pagerEnabled: true }), 200);
  const link = expectStatus(await ctx.owner.post(`/v1/branches/${ctx.branchId}/display-link/rotate`), [200, 201]);
  ctx.rsToken = link.body.token;
  const sock = await displaySocket(ctx.rsToken);
  ctx.rsSock = sock;
  const created = expectStatus(await createOrder(ctx.cashier, ctx.branchId, orderBody([item(ctx.cola.id)], { pagerNumber: 91 })), 201);
  let order = created.body;
  const since = sock.events.length;
  order = expectStatus(await setStatus(ctx.cashier, ctx.branchId, order, 'preparing'), [200, 201]).body;
  expectStatus(await setStatus(ctx.cashier, ctx.branchId, order, 'ready'), [200, 201]);
  await sock.waitFor('display.changed', () => true, 3000, since);
  const shown = expectStatus(await new Client().get(`/v1/public/display/${ctx.rsToken}`), 200);
  assert.ok(JSON.stringify(shown.body.ready).includes('91'), 'ready order not on the public list after the push');
});

t('Customer', F, 'The Ready screen receives no order data, only "refetch"', async (ctx) => {
  need();
  const types = ctx.rsSock.events.map((e) => e.type);
  assert.ok(types.every((x) => x === 'display.changed'), `unexpected events on the display socket: ${types.join(', ')}`);
  const payload = JSON.stringify(ctx.rsSock.events.map((e) => e.payload));
  assert.ok(!/orderId|customerName|pager|items|total/i.test(payload), `payload carries data: ${payload.slice(0, 200)}`);
});

t('Owner', F, 'Rotating the address disconnects the old Ready screens at once', async (ctx) => {
  need();
  expectStatus(await ctx.owner.post(`/v1/branches/${ctx.branchId}/display-link/rotate`), [200, 201]);
  await ctx.rsSock.waitDisconnect(3000);
  let failed = false;
  try { (await displaySocket(ctx.rsToken)).close(); } catch { failed = true; }
  assert.ok(failed, 'the old address still opens a socket');
});
