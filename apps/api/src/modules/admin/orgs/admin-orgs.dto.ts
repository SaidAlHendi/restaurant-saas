import {
  adminOrgActivateSchema,
  adminOrgIdParamSchema,
  adminOrgListQuerySchema,
  adminOrgStatusInputSchema,
} from '@app/shared';
import { createZodDto } from 'nestjs-zod';

export class AdminOrgListQueryDto extends createZodDto(adminOrgListQuerySchema) {}
export class AdminOrgIdParamDto extends createZodDto(adminOrgIdParamSchema) {}
export class AdminOrgActivateDto extends createZodDto(adminOrgActivateSchema) {}
export class AdminOrgStatusDto extends createZodDto(adminOrgStatusInputSchema) {}
