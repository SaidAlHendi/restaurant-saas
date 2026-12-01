import { randomBytes } from 'node:crypto';

import { type INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Agent } from 'supertest';

import { publicOrderPayloadSchema } from '@app/shared';

import { DRIZZLE, type DrizzleDb } from '../src/core/db/db.module';
import { withOrg } from '../src/core/db/with-org';
import { orders } from '../src/core/db/schema/ordering';
import { newUuidV7 } from '../src/lib/uuid';
import { EntitlementsService } from '../src/modules/billing/entitlements.service';
import { PublicOrderRepository } from '../src/modules/public-menu/public-order.repository';
import { PUBLIC_ORDER_RATE_LIMIT } from '../src/modules/public-menu/public-order.throttle';

import { asDemoOwner } from './catalog-helpers';
import { createTestApp } from './create-test-app';
import { apiAgent } from './http';
import { createIsolatedBranch, postOrder, seedCatalogProduct } from './ordering-helpers';

type CreatedOrder = {
  id: string;
  orgId: string;
  version: number;
  orderNumber: number;
  publicToken: string;
};

describe('Public order status (e2e)', () => {
  let app: INestApplication;
  let owner: Agent;
  let branchId: string;
  let productId: string;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    owner = await asDemoOwner(apiAgent(app));
    ({ branchId } = await createIsolatedBranch(owner));
    await owner.patch(`/v1/branches/${branchId}`).send({ pagerEnabled: true });
    ({ productId } = await seedCatalogProduct(apiAgent(app)));
  });

  afterAll(async () => {
    await app.close();
  });

  async function placeOrder(pagerNumber?: number): Promise<CreatedOrder> {
    const clientOrderId = newUuidV7();
    const res = await postOrder(
      owner,
      branchId,
      {
        clientOrderId,
        type: 'takeaway',
        pagerNumber,
        customerName: 'Private Person',
        notes: 'private note',
        items: [{ productId, quantity: 2, modifierIds: [] }],
      },
      clientOrderId,
    );
    expect(res.status).toBe(201);
    return res.body as CreatedOrder;
  }

  const read = (token: string) => apiAgent(app).get(`/v1/public/orders/${token}`);

  async function move(order: { id: string; version: number }, to: string) {
    const res = await owner
      .post(`/v1/branches/${branchId}/orders/${order.id}/status`)
      .send({ to, expectedVersion: order.version });
    expect(res.status).toBe(201);
    return res.body as { id: string; version: number };
  }

  it('gives every new order its own unguessable token', async () => {
    const first = await placeOrder();
    const second = await placeOrder();
    expect(first.publicToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(second.publicToken).not.toBe(first.publicToken);
  });

  it('says awaiting payment for a draft order', async () => {
    const order = await placeOrder();
    const repo = app.get(PublicOrderRepository);
    const real = await withOrg(app.get<DrizzleDb>(DRIZZLE), order.orgId, (tx) =>
      repo.findOrder(tx, order.orgId, order.id),
    );
    if (!real) {
      throw new Error('order not found');
    }
    jest.spyOn(repo, 'findOrder').mockResolvedValueOnce({ ...real, status: 'draft' });
    expect((await read(order.publicToken)).body).toMatchObject({ status: 'awaiting_payment' });
    jest.restoreAllMocks();
  });

  it('shows the status without login and follows the order', async () => {
    const order = await placeOrder(17);
    const res = await read(order.publicToken);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.body).toMatchObject({
      status: 'received',
      pickupNumber: 17,
      orderNumber: order.orderNumber,
    });

    const preparing = await move(order, 'preparing');
    expect((await read(order.publicToken)).body).toMatchObject({ status: 'preparing' });
    await move(preparing, 'ready');
    expect((await read(order.publicToken)).body).toMatchObject({ status: 'ready' });
  });

  it('returns only the allowed fields: no prices, customer or staff data', async () => {
    const order = await placeOrder();
    const res = await read(order.publicToken);
    const body = publicOrderPayloadSchema.strict().parse(res.body);
    expect(Object.keys(body).sort()).toEqual([
      'branchName',
      'items',
      'orderNumber',
      'pickupNumber',
      'serverTime',
      'status',
    ]);
    expect(body.items).toHaveLength(1);
    expect(Object.keys(body.items[0] ?? {}).sort()).toEqual(['name', 'quantity']);
    expect(body.items[0]?.quantity).toBe(2);
    expect(res.text).not.toMatch(/price|total|minor|currency|customer|Private Person|private note|createdBy|membership/i);
  });

  it('answers 304 until something changes', async () => {
    const order = await placeOrder();
    const first = await read(order.publicToken);
    const etag = first.headers['etag'] as string;
    expect(etag).toBeTruthy();

    const same = await read(order.publicToken).set('If-None-Match', etag);
    expect(same.status).toBe(304);
    expect(same.text).toBe('');
    expect((await read(order.publicToken).set('If-None-Match', `W/${etag}`)).status).toBe(304);

    await move(order, 'preparing');
    const changed = await read(order.publicToken).set('If-None-Match', etag);
    expect(changed.status).toBe(200);
    expect(changed.headers['etag']).not.toBe(etag);
  });

  it('answers unknown and malformed tokens identically with 404', async () => {
    const unknown = await read(randomBytes(16).toString('base64url'));
    const malformed = await read('nope');
    const tooLong = await read('a'.repeat(500));
    for (const res of [unknown, malformed, tooLong]) {
      expect(res.status).toBe(404);
      expect(res.headers['cache-control']).toBe('private, no-store');
      const { error } = res.body as { error: { code: string; message: string } };
      expect(error).toMatchObject({ code: 'NOT_FOUND', message: 'Not found' });
    }
  });

  it('never reaches an order of another organization', async () => {
    const order = await placeOrder();
    const db = app.get<DrizzleDb>(DRIZZLE);
    const repo = app.get(PublicOrderRepository);
    const otherOrgId = newUuidV7();

    // The read runs org-scoped: under any other organization RLS hides the row and its lines.
    const foreign = await withOrg(db, otherOrgId, async (tx) => ({
      byToken: await tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.publicToken, order.publicToken)),
      order: await repo.findOrder(tx, order.orgId, order.id),
      items: await repo.listItems(tx, order.orgId, order.id),
    }));
    expect(foreign).toEqual({ byToken: [], order: undefined, items: [] });

    // The resolver gives a token its own order and organization, nothing else.
    const resolved = await db.execute(
      sql`SELECT org_id, order_id FROM public.public_resolve_order(${order.publicToken})`,
    );
    expect(resolved.rows).toEqual([{ org_id: order.orgId, order_id: order.id }]);
  });

  it('is gone for a suspended or cancelled restaurant, like the public menu', async () => {
    const order = await placeOrder();
    const repo = app.get(PublicOrderRepository);
    for (const status of ['suspended', 'cancelled']) {
      const spy = jest
        .spyOn(repo, 'resolveOrder')
        .mockResolvedValueOnce({ org_id: order.orgId, order_id: order.id, org_status: status });
      expect((await read(order.publicToken)).status).toBe(410);
      spy.mockRestore();
    }
  });

  it('stops working a day after the order is finished', async () => {
    const order = await placeOrder();
    const repo = app.get(PublicOrderRepository);
    const real = await withOrg(app.get<DrizzleDb>(DRIZZLE), order.orgId, (tx) =>
      repo.findOrder(tx, order.orgId, order.id),
    );
    if (!real) {
      throw new Error('order not found');
    }
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
    const spy = jest.spyOn(repo, 'findOrder');
    spy.mockResolvedValueOnce({ ...real, status: 'completed', completedAt: hoursAgo(23) });
    expect((await read(order.publicToken)).status).toBe(200);
    spy.mockResolvedValueOnce({ ...real, status: 'completed', completedAt: hoursAgo(25) });
    expect((await read(order.publicToken)).status).toBe(404);
    spy.mockResolvedValueOnce({ ...real, status: 'cancelled', cancelledAt: hoursAgo(25) });
    expect((await read(order.publicToken)).status).toBe(404);
    // An open order never expires, however old it is.
    spy.mockResolvedValueOnce({ ...real, status: 'preparing', updatedAt: hoursAgo(72) });
    expect((await read(order.publicToken)).status).toBe(200);
    spy.mockRestore();
  });

  it('is 404 when the plan does not include the status page', async () => {
    const order = await placeOrder();
    const can = jest.spyOn(app.get(EntitlementsService), 'can').mockResolvedValueOnce(false);
    expect((await read(order.publicToken)).status).toBe(404);
    can.mockRestore();
  });

  it('limits each visitor address, well above the polling rate', async () => {
    const previous = process.env['NODE_ENV'];
    const client = apiAgent(app);
    const ip = `test-${newUuidV7()}`;
    const token = randomBytes(16).toString('base64url');
    // The test guard skips throttling while NODE_ENV is "test".
    process.env['NODE_ENV'] = 'production';
    try {
      for (let i = 0; i < PUBLIC_ORDER_RATE_LIMIT.limit; i += 1) {
        const res = await client.get(`/v1/public/orders/${token}`).set('CF-Connecting-IP', ip);
        expect(res.status).toBe(404);
      }
      const blocked = await client.get(`/v1/public/orders/${token}`).set('CF-Connecting-IP', ip);
      expect(blocked.status).toBe(429);
      const neighbour = await client
        .get(`/v1/public/orders/${token}`)
        .set('CF-Connecting-IP', `${ip}-other`);
      expect(neighbour.status).toBe(404);
    } finally {
      process.env['NODE_ENV'] = previous;
    }
  }, 60_000);
});
