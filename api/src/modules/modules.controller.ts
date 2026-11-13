import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { toggleModuleSchema } from '@home/shared';
import { parse } from '../common/problem';
import { AuthUser, CurrentUser, JwtGuard } from '../auth/jwt.guard';
import { ModulesService } from './modules.service';

@Controller('modules')
@UseGuards(JwtGuard)
export class ModulesController {
  constructor(private readonly svc: ModulesService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.userId);
  }

  @Put(':key')
  toggle(@CurrentUser() u: AuthUser, @Param('key') key: string, @Body() body: unknown) {
    return this.svc.toggle(u.userId, key, parse(toggleModuleSchema, body).isEnabled);
  }
}
