import { Inject, Injectable } from '@nestjs/common';
import { DISPLAY_CHANGED_EVENT } from '@app/shared';
import { Emitter } from '@socket.io/redis-emitter';
import type Redis from 'ioredis';

import { REALTIME_NAMESPACE, branchRoom, displayRoom } from '../realtime/realtime-rooms';
import { REDIS } from '../redis/redis.module';

import type { EventPublisher, OutboxEventRow } from './event-publisher';

function affectsReadyScreen(type: string): boolean {
  return type.startsWith('order.') || type === 'data.changed' || type === 'branch.settings_updated';
}

/**
 * Publishes via Socket.io Redis emitter. Uses the default Redis key prefix `socket.io`
 * (same as @socket.io/redis-adapter) so API gateway instances receive broadcasts.
 */
@Injectable()
export class SocketIoRedisEventPublisher implements EventPublisher {
  private readonly emitter: Emitter;

  constructor(@Inject(REDIS) redis: Redis) {
    this.emitter = new Emitter(redis);
  }

  publish(event: OutboxEventRow): Promise<void> {
    if (!event.branchId) {
      return Promise.reject(new Error('Outbox event is missing branchId'));
    }
    const room = branchRoom(event.branchId);
    const ns = this.emitter.of(REALTIME_NAMESPACE);
    ns.to(room).emit(event.type, event.payload);
    if (affectsReadyScreen(event.type)) {
      // The Ready screen only needs to know "refetch"; it never receives order data.
      ns.to(displayRoom(event.branchId)).emit(DISPLAY_CHANGED_EVENT, { version: Date.now() });
    }
    return Promise.resolve();
  }
}
