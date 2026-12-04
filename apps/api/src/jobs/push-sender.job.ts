import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { ENV, type Env } from '../config/config.module';
import { captureJobError } from '../core/observability/sentry';
import { OutboxPublisherService } from '../core/outbox/outbox-publisher.service';
import { PushSenderService } from '../core/push/push-sender.service';
import { PushRepository } from '../core/push/push.repository';

const PURGE_INTERVAL_MS = 60 * 60 * 1000;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Drains the push lane of the outbox on its own timer, and once an hour removes subscriptions of
 * orders that finished more than a day ago. Runs even with push off, so nothing piles up.
 */
@Injectable()
export class PushSenderJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PushSenderJob.name);
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private inFlight: Promise<void> | undefined;
  private lastPurgeAt = 0;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly outbox: OutboxPublisherService,
    private readonly sender: PushSenderService,
    private readonly repo: PushRepository,
  ) {}

  onModuleInit(): void {
    this.schedule(0);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timeout);
    if (!this.inFlight) {
      return;
    }
    let cap: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      this.inFlight,
      new Promise<void>((resolve) => {
        cap = setTimeout(resolve, this.env.OUTBOX_SHUTDOWN_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(cap);
  }

  async tick(): Promise<void> {
    try {
      await this.outbox.processBatch('push', (event) => this.sender.handle(event));
      if (Date.now() - this.lastPurgeAt >= PURGE_INTERVAL_MS) {
        this.lastPurgeAt = Date.now();
        await this.repo.purgeFinished();
      }
    } catch (err: unknown) {
      this.logger.error({ err: errorMessage(err) }, 'push sender tick failed');
      captureJobError(err, 'push-sender');
    }
  }

  private schedule(delayMs: number): void {
    if (this.stopped) {
      return;
    }
    this.timeout = setTimeout(() => {
      this.inFlight = this.tick().finally(() => {
        this.inFlight = undefined;
        this.schedule(this.env.OUTBOX_PUBLISHER_INTERVAL_MS);
      });
    }, delayMs);
  }
}
