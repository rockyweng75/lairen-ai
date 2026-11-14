import { Controller, Get, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DbModule } from './db/db.module';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { JwtGuard } from './auth/jwt.guard';
import { HouseholdContextService } from './households/household-context.service';
import { HouseholdsController } from './households/households.controller';
import { HouseholdsService } from './households/households.service';
import { InvitationsController } from './invitations/invitations.controller';
import { InvitationsService } from './invitations/invitations.service';
import { MembersController } from './members/members.controller';
import { MembersService } from './members/members.service';
import { ModulesController } from './modules/modules.controller';
import { ModulesService } from './modules/modules.service';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { SyncController } from './sync/sync.controller';
import { SyncService } from './sync/sync.service';
import { AssetsService } from './inventory/assets.service';
import { FilesService } from './inventory/files.service';
import { FilesController, InventoryControllers } from './inventory';
import { ItemsService } from './inventory/items.service';
import { LocationsService } from './inventory/locations.service';
import { OnboardingService } from './inventory/onboarding.service';

@Controller('health')
class HealthController {
  @Get()
  ok() {
    return { ok: true };
  }
}

@Module({
  imports: [
    DbModule,
    JwtModule.register({ global: true, secret: process.env.JWT_SECRET ?? 'dev-secret-change-me' }),
  ],
  controllers: [
    HealthController, AuthController, HouseholdsController, InvitationsController, MembersController, ModulesController, SyncController, ...InventoryControllers, FilesController,
  ],
  providers: [
    JwtGuard, AuthService, HouseholdContextService, HouseholdsService, InvitationsService, MembersService, ModulesService,
    SyncService, RealtimeGateway, LocationsService, ItemsService, AssetsService, FilesService, OnboardingService,
  ],
})
export class AppModule {}
