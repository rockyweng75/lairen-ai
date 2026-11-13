import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { MODULE_REGISTRY, type CreateHouseholdInput, type CurrentHouseholdResponse, type HouseholdDto } from '@home/shared';
import { DB, Db } from '../db/db.module';
import { householdModules, households, memberships } from '../db/schema';
import { conflict } from '../common/problem';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { HouseholdContextService } from './household-context.service';

@Injectable()
export class HouseholdsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ctx: HouseholdContextService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** 建立家庭：一併建立 Membership(Admin) 與模組預設狀態（單一交易） */
  async create(userId: string, input: CreateHouseholdInput): Promise<HouseholdDto> {
    if (await this.ctx.find(userId)) throw conflict('你已經加入一個家庭了');
    const id = input.id ?? randomUUID();
    const chosen = input.modules ? new Set<string>(input.modules) : null;
    await this.db.transaction(async (tx) => {
      await tx.insert(households).values({ id, name: input.name, createdBy: userId });
      await tx.insert(memberships).values({ householdId: id, userId, role: 'Admin', createdBy: userId });
      await tx.insert(householdModules).values(
        MODULE_REGISTRY.map((m) => ({
          householdId: id,
          moduleKey: m.key,
          isEnabled: m.required || (!m.comingSoon && (chosen ? chosen.has(m.key) : m.defaultEnabled)),
          sortOrder: m.sortOrder,
          createdBy: userId,
        })),
      );
    });
    await this.realtime.refreshUser(userId);
    return { id, name: input.name, role: 'Admin' };
  }

  async current(userId: string): Promise<CurrentHouseholdResponse> {
    const c = await this.ctx.find(userId);
    if (!c) return { household: null };
    const [h] = await this.db.select().from(households).where(eq(households.id, c.householdId));
    return { household: { id: h.id, name: h.name, role: c.role } };
  }

  async rename(userId: string, id: string, name: string): Promise<HouseholdDto> {
    const c = await this.ctx.requireAdmin(userId);
    if (c.householdId !== id) throw conflict('只能修改自己的家庭');
    await this.db.update(households).set({ name, updatedAt: new Date() }).where(eq(households.id, id));
    this.realtime.emitChanged(id, 'household', id);
    return { id, name, role: c.role };
  }
}
