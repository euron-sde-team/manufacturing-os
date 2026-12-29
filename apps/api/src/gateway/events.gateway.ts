import { Logger, UnauthorizedException } from '@nestjs/common';
import { OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit, WebSocketGateway, WebSocketServer, MessageBody, ConnectedSocket, SubscribeMessage } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { GatewayService } from './gateway.service';

@WebSocketGateway({ cors: { origin: '*' } })
export class EventsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer() server!: Server;

  constructor(private readonly gateway: GatewayService) {}

  afterInit(): void {
    this.gateway.attach(this.server);
    // Authenticate in middleware, before the handshake completes: a bad
    // token gets connect_error and never sees a connected socket.
    this.server.use((client: Socket, next: (err?: Error) => void) => {
      const token = client.handshake.auth?.token as string | undefined;
      const user = token ? this.gateway.verifyToken(token) : null;
      if (!user) {
        this.logger.warn('Socket connection rejected: invalid or missing token');
        next(new Error('Invalid or missing token'));
        return;
      }
      client.data.user = user;
      next();
    });
  }

  handleConnection(client: Socket): void {
    const user = client.data.user;
    if (!user) return;
    for (const room of this.gateway.roomsFor(user)) client.join(room);
  }

  handleDisconnect(client: Socket): void {
    const user = client.data.user;
    if (user) this.logger.log(`Socket disconnected for ${user.id}`);
  }

  @SubscribeMessage('joinSite')
  handleJoinSite(@ConnectedSocket() client: Socket, @MessageBody() siteId: string): { joined: boolean } {
    const user = client.data.user;
    if (!user) throw new UnauthorizedException('Not authenticated');
    if (!this.gateway.canJoinSite(user, siteId)) {
      throw new UnauthorizedException('Site not in user scope');
    }
    client.join(`site:${siteId}`);
    return { joined: true };
  }
}
