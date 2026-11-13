import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { updateMemberSchema } from '@home/shared';
import { parse } from '../common/problem';
import { AuthUser, CurrentUser, JwtGuard } from '../auth/jwt.guard';
import { MembersService } from './members.service';

@Controller('members')
@UseGuards(JwtGuard)
export class MembersController {
  constructor(private readonly svc: MembersService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.userId);
  }

  @Post('leave')
  @HttpCode(204)
  leave(@CurrentUser() u: AuthUser) {
    return this.svc.leave(u.userId);
  }

  @Patch(':id')
  changeRole(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.svc.changeRole(u.userId, id, parse(updateMemberSchema, body).role);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(u.userId, id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  restore(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.restore(u.userId, id);
  }
}
