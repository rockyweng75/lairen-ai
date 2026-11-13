import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthUser, CurrentUser, JwtGuard } from '../auth/jwt.guard';
import { SyncService } from './sync.service';

@Controller('sync')
@UseGuards(JwtGuard)
export class SyncController {
  constructor(private readonly svc: SyncService) {}

  @Get()
  changes(@CurrentUser() u: AuthUser, @Query('since') since?: string) {
    return this.svc.changes(u.userId, since);
  }
}
