import { Inject, forwardRef } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { ChangedEvent } from '@home/shared';
import type { Namespace, Socket } from 'socket.io';
import { HouseholdContextService } from '../households/household-context.service';

const room = (householdId: string) => `household:${householdId}`;

/** Socket.IO /household：以 HouseholdId 分房，事件 changed { entity, id }，用戶端收到後拉增量 */
@WebSocketGateway({ namespace: '/household', cors: { origin: true } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Namespace;

  constructor(
    private readonly jwt: JwtService,
    @Inject(forwardRef(() => HouseholdContextService)) private readonly ctx: HouseholdContextService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token = (client.handshake.auth?.token as string | undefined) ?? '';
      const payload = this.jwt.verify<{ sub: string; typ: string }>(token);
      if (payload.typ !== 'access') throw new Error('wrong token');
      client.data.userId = payload.sub;
      await this.rejoin(client);
      client.emit('ready');
    } catch {
      client.emit('unauthorized');
      client.disconnect(true);
    }
  }

  /** 使用者加入／離開家庭後重新分房 */
  async refreshUser(userId: string) {
    const sockets = await this.server.fetchSockets();
    for (const s of sockets) {
      if (s.data.userId === userId) await this.rejoin(s as unknown as Socket);
    }
  }

  private async rejoin(client: Socket) {
    for (const r of client.rooms) if (r.startsWith('household:')) client.leave(r);
    const c = await this.ctx.find(client.data.userId);
    if (c) client.join(room(c.householdId));
  }

  emitChanged(householdId: string, entity: string, id: string) {
    this.server?.to(room(householdId)).emit('changed', { entity, id } satisfies ChangedEvent);
  }
}
