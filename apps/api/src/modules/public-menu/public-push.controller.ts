import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { Public } from '../../core/auth/public.decorator';

import { PublicPushSubscriptionDto, PublicPushUnsubscribeDto } from './dto/public-push.dto';
import { PUBLIC_PUSH_RATE_LIMIT, publicClientIp } from './public-order.throttle';
import { PublicPushService } from './public-push.service';

@Public()
@Throttle({ default: { ...PUBLIC_PUSH_RATE_LIMIT, getTracker: publicClientIp } })
@Controller('v1/public')
export class PublicPushController {
  constructor(private readonly push: PublicPushService) {}

  @Get('push/key')
  @Header('Cache-Control', 'private, no-store')
  getKey() {
    return this.push.publicKey();
  }

  @Post('orders/:token/push-subscription')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  async subscribe(@Param('token') token: string, @Body() body: PublicPushSubscriptionDto) {
    await this.push.subscribe(token, body);
  }

  @Delete('orders/:token/push-subscription')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  async unsubscribe(@Param('token') token: string, @Body() body: PublicPushUnsubscribeDto) {
    await this.push.unsubscribe(token, body.endpoint);
  }
}
