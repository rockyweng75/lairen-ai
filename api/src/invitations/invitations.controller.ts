import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { acceptInvitationSchema, createInvitationSchema } from '@home/shared';
import { parse } from '../common/problem';
import { AuthUser, CurrentUser, JwtGuard } from '../auth/jwt.guard';
import { InvitationsService } from './invitations.service';

@Controller('invitations')
@UseGuards(JwtGuard)
export class InvitationsController {
  constructor(private readonly svc: InvitationsService) {}

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.create(u.userId, parse(createInvitationSchema, body ?? {}).role);
  }

  @Delete(':id')
  @HttpCode(204)
  revoke(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.revoke(u.userId, id);
  }

  @Get(':code')
  preview(@Param('code') code: string) {
    return this.svc.preview(code);
  }

  @Post(':code/accept')
  @HttpCode(200)
  accept(@CurrentUser() u: AuthUser, @Param('code') code: string, @Body() body: unknown) {
    return this.svc.accept(u.userId, code, parse(acceptInvitationSchema, body ?? {}).displayName);
  }
}
