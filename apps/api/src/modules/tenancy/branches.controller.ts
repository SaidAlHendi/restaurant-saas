import { Body, Controller, Get, Param, Patch, Post, ParseUUIDPipe, Query } from '@nestjs/common';

import { RequireBranchScope } from '../../core/permissions/require-branch-scope.decorator';
import { RequirePermission } from '../../core/permissions/require-permission.decorator';
import { Ctx } from '../../core/context/context.decorator';
import type { RequestContext } from '../../core/context/request-context';
import { CreateBranchBodyDto, PatchBranchBodyDto } from './dto/branch.dto';
import { BranchesService } from './branches.service';
import { PageQueryDto } from '../../core/validation/page-query.dto';
import { NotifyChange } from '../../core/realtime/notify-change.decorator';

@Controller('v1/branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @RequirePermission('branches.read')
  @Get()
  list(@Ctx() ctx: RequestContext, @Query() query: PageQueryDto) {
    return this.branches.list(ctx, query);
  }

  @RequirePermission('branches.manage')
  @NotifyChange('branch')
  @Post()
  create(@Ctx() ctx: RequestContext, @Body() body: CreateBranchBodyDto) {
    return this.branches.create(ctx, body);
  }

  @RequirePermission('orders.read')
  @RequireBranchScope()
  @Get(':branchId/pin-users')
  listPinUsers(@Ctx() ctx: RequestContext, @Param('branchId', ParseUUIDPipe) branchId: string) {
    return this.branches.listPinUsers(ctx, branchId);
  }

  @RequirePermission('branches.manage')
  @Get(':branchId/display-link')
  getDisplayLink(@Ctx() ctx: RequestContext, @Param('branchId', ParseUUIDPipe) branchId: string) {
    return this.branches.getDisplayLink(ctx, branchId);
  }

  @RequirePermission('branches.manage')
  @NotifyChange('branch')
  @Post(':branchId/display-link/rotate')
  rotateDisplayLink(
    @Ctx() ctx: RequestContext,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.branches.rotateDisplayLink(ctx, branchId);
  }

  @RequirePermission('branches.manage')
  @NotifyChange('branch')
  @Patch(':branchId')
  patch(
    @Ctx() ctx: RequestContext,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: PatchBranchBodyDto,
  ) {
    return this.branches.patch(ctx, branchId, body);
  }
}
