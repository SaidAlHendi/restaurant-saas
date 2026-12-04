import { randomBytes } from 'node:crypto';

import { type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import type { Agent } from 'supertest';
import { generateVAPIDKeys } from 'web-push';

import { ConfigModule } from '../src/config/config.module';
import { resetEnvCacheForTests } from '../src/config/env';
import { DRIZZLE, type DrizzleDb } from '../src/core/db/db.module';
import { withOrg } from '../src/core/db/with-org';
import { WORKER_DRIZZLE, type WorkerDrizzleDb } from '../src/core/db/worker-db.module';
import { OutboxPublisherModule } from '../src/core/outbox/outbox-publisher.module';
import { OutboxPublisherService } from '../src/core/outbox/outbox-publisher.service';
import { PushModule } from '../src/core/push/push.module';
import { PushSenderService } from '../src/core/push/push-sender.service';
import { PUSH_TRANSPORT } from '../src/core/push/push-transport';
import { PushRepository } from '../src/core/push/push.repository';
import { newUuidV7 } from '../src/lib/uuid';
import { EntitlementsService } from '../src/modules/billing/entitlements.service';

import { asDemoOwner } from './catalog-helpers';
import { createTestApp } from './create-test-app';
import { apiAgent } from './http';
import { createIsolatedBranch, postOrder, seedCatalogProduct } from './ordering-helpers';

type Order = { id: string; orgId: string; version: number; publicToken: string };

const subscription = (name: string = newUuidV7()) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: `B${'a'.repeat(86)}`, auth: 'b'.repeat(22) },
  locale: 'en',
});

describe('Web Push for order ready (e2e)', () => {
  let app: INestApplication;
  let workerModule: TestingModule;
  let owner: Agent;
  let branchId: string;
  let productId: string;
  const send = jest.fn(() => Promise.resolve({}));
  const keys = generateVAPIDKeys();

  beforeAll(async () => {
    process.env['VAPID_PUBLIC_KEY'] = keys.publicKey;
    process.env['VAPID_PRIVATE_KEY'] = keys.privateKey;
    process.env['VAPID_SUBJECT'] = 'mailto:support@example.com';
    resetEnvCacheForTests();
    ({ app } = await createTestApp());
    workerModule = await Test.createTestingModule({
      imports: [ConfigModule, OutboxPublisherModule, PushModule],
    })
      .overrideProvider(PUSH_TRANSPORT)
      .useValue({ sendNotification: send })
      .compile();
    owner = await asDemoOwner(apiAgent(app));
    ({ branchId } = await createIsolatedBranch(owner));
    ({ productId } = await seedCatalogProduct(apiAgent(app)));
  });

  afterAll(async () => {
    await workerModule.close();
    await app.close();
    delete process.env['VAPID_PUBLIC_KEY'];
    delete process.env['VAPID_PRIVATE_KEY'];
    delete process.env['VAPID_SUBJECT'];
    resetEnvCacheForTests();
  });

  async function placeOrder(): Promise<Order> {
    const clientOrderId = newUuidV7();
    const res = await postOrder(
      owner,
      branchId,
      { clientOrderId, type: 'takeaway', items: [{ productId, quantity: 1, modifierIds: [] }] },
      clientOrderId,
    );
    expect(res.status).toBe(201);
    return res.body as Order;
  }

  async function move(order: Order, to: string, extra: object = {}): Promise<Order> {
    const res = await owner
      .post(`/v1/branches/${branchId}/orders/${order.id}/status`)
      .send({ to, expectedVersion: order.version, ...extra });
    expect(res.status).toBe(201);
    return { ...order, version: (res.body as Order).version };
  }

  const url = (token: string) => `/v1/public/orders/${token}/push-subscription`;
  const subscribe = (token: string, body: object = subscription()) =>
    apiAgent(app).post(url(token)).send(body);

  const rows = (order: Order) =>
    withOrg(app.get<DrizzleDb>(DRIZZLE), order.orgId, async (tx) => {
      const result = await tx.execute(
        sql`SELECT endpoint, notified_at FROM push_subscriptions WHERE order_id = ${order.id}::uuid`,
      );
      return result.rows as { endpoint: string; notified_at: string | null }[];
    });

  const drain = () =>
    workerModule
      .get(OutboxPublisherService)
      .processBatch('push', (event) => workerModule.get(PushSenderService).handle(event), 100);

  it('hands out the public key only', async () => {
    const res = await apiAgent(app).get('/v1/public/push/key');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ publicKey: keys.publicKey });
  });

  it('stores one row, also when the same endpoint subscribes twice', async () => {
    const order = await placeOrder();
    const body = subscription();
    expect((await subscribe(order.publicToken, body)).status).toBe(204);
    expect((await subscribe(order.publicToken, body)).status).toBe(204);
    expect(await rows(order)).toEqual([{ endpoint: body.endpoint, notified_at: null }]);
  });

  it('rejects another host, plain http and a malformed body', async () => {
    const order = await placeOrder();
    for (const endpoint of ['https://example.com/x', 'http://fcm.googleapis.com/x']) {
      const res = await subscribe(order.publicToken, { ...subscription(), endpoint });
      expect(res.status).toBe(422);
    }
    const bad = await subscribe(order.publicToken, { ...subscription(), keys: { p256dh: 'x' } });
    expect(bad.status).toBe(400);
    expect(await rows(order)).toEqual([]);
  });

  it('rejects the sixth device', async () => {
    const order = await placeOrder();
    for (let i = 0; i < 5; i += 1) {
      expect((await subscribe(order.publicToken)).status).toBe(204);
    }
    const sixth = await subscribe(order.publicToken);
    expect(sixth.status).toBe(422);
    expect(sixth.body).toMatchObject({ error: { code: 'PUSH_SUBSCRIPTION_LIMIT' } });
    expect(await rows(order)).toHaveLength(5);
  });

  it('is 404 for an unknown token and for a plan without the feature', async () => {
    expect((await subscribe(randomBytes(16).toString('base64url'))).status).toBe(404);
    const order = await placeOrder();
    const can = jest.spyOn(app.get(EntitlementsService), 'can').mockResolvedValueOnce(false);
    expect((await subscribe(order.publicToken)).status).toBe(404);
    can.mockRestore();
  });

  it('rejects a finished order', async () => {
    const order = await placeOrder();
    await move(order, 'cancelled', { reason: 'test' });
    const res = await subscribe(order.publicToken);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: { code: 'ORDER_FINISHED' } });
  });

  it('removes the row on unsubscribe', async () => {
    const order = await placeOrder();
    const body = subscription();
    await subscribe(order.publicToken, body);
    const res = await apiAgent(app)
      .delete(url(order.publicToken))
      .send({ endpoint: body.endpoint });
    expect(res.status).toBe(204);
    expect(await rows(order)).toEqual([]);
  });

  it('notifies once when ready, and again only after going back to the kitchen', async () => {
    await drain();
    let order = await placeOrder();
    await subscribe(order.publicToken);
    order = await move(order, 'preparing');
    await drain();
    send.mockClear();

    order = await move(order, 'ready');
    await drain();
    expect(send).toHaveBeenCalledTimes(1);
    expect((await rows(order))[0]?.notified_at).not.toBeNull();
    await drain();
    expect(send).toHaveBeenCalledTimes(1);

    order = await move(order, 'preparing', { undo: true });
    expect((await rows(order))[0]?.notified_at).toBeNull();
    await move(order, 'ready');
    await drain();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('lets the worker read subscriptions but not orders, and purges old ones', async () => {
    const order = await placeOrder();
    await subscribe(order.publicToken);
    const workerDb = workerModule.get<WorkerDrizzleDb>(WORKER_DRIZZLE);
    await expect(workerDb.execute(sql`SELECT id FROM orders LIMIT 1`)).rejects.toThrow();
    await expect(
      workerDb.execute(sql`UPDATE push_subscriptions SET endpoint = 'x'`),
    ).rejects.toThrow();

    await move(order, 'cancelled', { reason: 'test' });
    const repo = workerModule.get(PushRepository);
    await repo.purgeFinished();
    expect(await rows(order)).toHaveLength(1);
    await withOrg(app.get<DrizzleDb>(DRIZZLE), order.orgId, (tx) =>
      tx.execute(
        sql`UPDATE orders SET cancelled_at = now() - interval '25 hours' WHERE id = ${order.id}::uuid`,
      ),
    );
    expect(await repo.purgeFinished()).toBeGreaterThanOrEqual(1);
    expect(await rows(order)).toEqual([]);
  });
});
