import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { Public } from '../../../core/auth/public.decorator';
import { AdminAuthGuard } from '../admin-auth.guard';
import { AdminCtx, type AdminContext } from '../admin-context';
import { RequireAdminRole } from '../require-admin-role.decorator';
import {
  AdminOrgActivateDto,
  AdminOrgIdParamDto,
  AdminOrgListQueryDto,
  AdminOrgStatusDto,
} from './admin-orgs.dto';
import { AdminOrgsService } from './admin-orgs.service';
import { NotifyChange } from '../../../core/realtime/notify-change.decorator';

/**
 * Reads are open to every admin role; status changes (suspend, reactivate) need the `super` role, manual
 * activation the `billing` role. All writes are audited.
 */
@Public()
@UseGuards(AdminAuthGuard)
@Controller('v1/admin/orgs')
export class AdminOrgsController {
  constructor(private readonly orgs: AdminOrgsService) {}

  @Get()
  list(@Query() query: AdminOrgListQueryDto) {
    return this.orgs.list(query);
  }

  @Get(':id')
  get(@Param() params: AdminOrgIdParamDto) {
    return this.orgs.get(params.id);
  }

  /** Suspend or reactivate. Suspending also drops the restaurant's open realtime screens. */
  @NotifyChange('plan', {
    org: 'param:id',
    kick: (req) => (req.body as { status?: string } | undefined)?.status === 'suspended',
  })
  @Patch(':id/status')
  @RequireAdminRole('super')
  setStatus(
    @Param() params: AdminOrgIdParamDto,
    @Body() body: AdminOrgStatusDto,
    @AdminCtx() admin: AdminContext,
  ) {
    return this.orgs.setStatus(params.id, body, admin);
  }

  @NotifyChange('plan', { org: 'param:id' })
  @Post(':id/activate')
  @HttpCode(200)
  @RequireAdminRole('billing')
  activate(
    @Param() params: AdminOrgIdParamDto,
    @Body() body: AdminOrgActivateDto,
    @AdminCtx() admin: AdminContext,
  ) {
    return this.orgs.activate(params.id, body, admin);
  }
}
