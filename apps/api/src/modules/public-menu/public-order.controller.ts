import { Controller, Get, Headers, Param, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';

import { Public } from '../../core/auth/public.decorator';

import { publicOrderEtag } from './public-order.mapper';
import { PublicOrderService } from './public-order.service';
import { PUBLIC_ORDER_RATE_LIMIT, publicClientIp } from './public-order.throttle';

@Public()
@Throttle({ default: { ...PUBLIC_ORDER_RATE_LIMIT, getTracker: publicClientIp } })
@Controller('v1/public')
export class PublicOrderController {
  constructor(private readonly publicOrders: PublicOrderService) {}

  /** Polled every few seconds by the customer's phone; never cached by a CDN. */
  @Get('orders/:token')
  async getOrder(
    @Param('token') token: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'private, no-store');
    const body = await this.publicOrders.getOrder(token);
    const etag = publicOrderEtag(body);
    res.setHeader('ETag', etag);
    // A proxy that compresses the response may weaken the tag to W/"...".
    if (ifNoneMatch?.replace(/^W\//, '') === etag) {
      res.status(304);
      return undefined;
    }
    return body;
  }
}
