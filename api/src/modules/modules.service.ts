import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { checkModuleToggle, getModule, MODULE_REGISTRY, type ModuleDto } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { householdModules } from '../db/schema';
import { badRequest } from '../common/problem';
import { HouseholdContextService } from '../households/household-context.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class ModulesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async list(userId: string): Promise<ModuleDto[]> {
    const c = await this.ctx.require(userId);
    const rows = await this.db.select().from(householdModules).where(eq(householdModules.householdId, c.householdId));
    const byKey = new Map(rows.map((r) => [r.moduleKey, r]));
    return MODULE_REGISTRY.map((def) => {
      const row = byKey.get(def.key);
      return {
        key: def.key, name: def.name, required: def.required, comingSoon: def.comingSoon,
        isEnabled: def.required || (row?.isEnabled ?? false),
        sortOrder: row?.sortOrder ?? def.sortOrder,
      };
    }).sort((a, b) => a.sortOrder - b.sortOrder);
  }

  /** 停用只隱藏入口，不刪資料；僅 Admin 可變更 */
  async toggle(userId: string, key: string, isEnabled: boolean): Promise<ModuleDto> {
    const c = await this.ctx.requireAdmin(userId);
    const reason = checkModuleToggle(key, isEnabled);
    if (reason) throw badRequest(reason);
    const def = getModule(key)!;
    const now = new Date();
    const [row] = await this.db
      .insert(householdModules)
      .values({ householdId: c.householdId, moduleKey: key, isEnabled, sortOrder: def.sortOrder, createdBy: userId })
      .onConflictDoUpdate({ target: [householdModules.householdId, householdModules.moduleKey], set: { isEnabled, updatedAt: now } })
      .returning();
    this.realtime.emitChanged(c.householdId, 'module', row.id);
    return { key: def.key, name: def.name, required: def.required, comingSoon: def.comingSoon, isEnabled, sortOrder: row.sortOrder };
  }
}
