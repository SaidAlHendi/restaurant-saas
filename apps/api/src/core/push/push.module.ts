import { Module } from '@nestjs/common';

import { WorkerDbModule } from '../db/worker-db.module';

import { PushSenderService } from './push-sender.service';
import { PUSH_TRANSPORT, webPushTransport } from './push-transport';
import { PushRepository } from './push.repository';

/** Worker side of Web Push. */
@Module({
  imports: [WorkerDbModule],
  providers: [
    PushRepository,
    PushSenderService,
    { provide: PUSH_TRANSPORT, useValue: webPushTransport },
  ],
  exports: [PushRepository, PushSenderService],
})
export class PushModule {}
