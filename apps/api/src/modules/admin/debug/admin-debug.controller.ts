import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';

import { Public } from '../../../core/auth/public.decorator';
import { AdminAuthGuard } from '../admin-auth.guard';
import { RequireAdminRole } from '../require-admin-role.decorator';

/** Lets a super admin check that Sentry receives errors (staging runbook). Always fails on purpose. */
@Public()
@UseGuards(AdminAuthGuard)
@RequireAdminRole('super')
@Controller('v1/admin/debug')
export class AdminDebugController {
  @Post('sentry-test')
  @HttpCode(200)
  sentryTest(): never {
    throw new Error('Sentry test error from POST /v1/admin/debug/sentry-test');
  }
}
