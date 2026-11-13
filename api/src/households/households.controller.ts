import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { createHouseholdSchema, updateHouseholdSchema } from '@home/shared';
import { parse } from '../common/problem';
import { AuthUser, CurrentUser, JwtGuard } from '../auth/jwt.guard';
import { HouseholdsService } from './households.service';

@Controller('households')
@UseGuards(JwtGuard)
export class HouseholdsController {
  constructor(private readonly svc: HouseholdsService) {}

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.create(u.userId, parse(createHouseholdSchema, body));
  }

  @Get('current')
  current(@CurrentUser() u: AuthUser) {
    return this.svc.current(u.userId);
  }

  @Patch(':id')
  rename(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.svc.rename(u.userId, id, parse(updateHouseholdSchema, body).name);
  }
}
