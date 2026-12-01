import { Module, forwardRef } from '@nestjs/common';

import { MENU_CACHE_PURGER } from '../../core/cache/menu-cache-purger';
import { NoopMenuCachePurger } from '../../core/cache/noop-menu-cache-purger';
import { BillingModule } from '../billing/billing.module';

import { PublicMenuController } from './public-menu.controller';
import { PublicMenuRepository } from './public-menu.repository';
import { PublicMenuService } from './public-menu.service';
import { PublicOrderController } from './public-order.controller';
import { PublicOrderRepository } from './public-order.repository';
import { PublicOrderService } from './public-order.service';
import { PublicPushController } from './public-push.controller';
import { PublicPushRepository } from './public-push.repository';
import { PublicPushService } from './public-push.service';

@Module({
  imports: [forwardRef(() => BillingModule)],
  controllers: [PublicMenuController, PublicOrderController, PublicPushController],
  providers: [
    PublicMenuRepository,
    PublicMenuService,
    PublicOrderRepository,
    PublicOrderService,
    PublicPushRepository,
    PublicPushService,
    NoopMenuCachePurger,
    { provide: MENU_CACHE_PURGER, useExisting: NoopMenuCachePurger },
  ],
  exports: [MENU_CACHE_PURGER, NoopMenuCachePurger],
})
export class PublicMenuModule {}
