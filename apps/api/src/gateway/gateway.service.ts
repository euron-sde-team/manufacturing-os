import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Server } from 'socket.io';
import { toAuthUser, type AuthUser, type JwtPayload } from '../auth/auth.types';

/**
 * Fan-out hub: `publish` is called by the BullMQ consumer with the
 * persisted event row and is forwarded to socket.io rooms. Rooms are
 * `org:<orgId>` and `site:<siteId>`. Authentication is checked once at
 * connect (gateway), never again — clients are scoped at join time by the
 * JWT's own org/site claims.
 */
export interface DomainEventPayload {
  type: string;
  orgId?: string | null;
  siteId?: string | null;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
}

@Injectable()
export class GatewayService {
  private server: Server | null = null;
  private readonly jwt: JwtService;

  constructor(jwt: JwtService) {
    this.jwt = jwt;
  }

  attach(server: Server): void {
    this.server = server;
  }

  /** Verify a Bearer token; returns the principal or null. */
  verifyToken(token: string): AuthUser | null {
    if (!token) return null;
    try {
      const payload = this.jwt.verify<JwtPayload>(token.replace(/^Bearer\s+/i, ''));
      if (!payload?.sub) return null;
      return toAuthUser(payload);
    } catch {
      return null;
    }
  }

  /**
   * Join the rooms the user is authorized for. Returns the room names joined,
   * or an empty array when the user has no org (e.g. super admin platform
   * scope: still gets nothing via rooms — platform views poll REST).
   */
  roomsFor(user: AuthUser): string[] {
    const rooms: string[] = [];
    if (user.orgId) rooms.push(`org:${user.orgId}`);
    for (const siteId of user.siteIds ?? []) rooms.push(`site:${siteId}`);
    return rooms;
  }

  /** Publish to the org/site rooms of an event. */
  publish(event: DomainEventPayload): void {
    if (!this.server) return;
    if (event.orgId) this.server.to(`org:${event.orgId}`).emit('event', event);
    if (event.siteId) this.server.to(`site:${event.siteId}`).emit('event', event);
  }

  /**
   * Guard used by joinSite: a client may join `site:<id>` only when the id
   * is in their JWT siteIds (or their org matches when the caller supplies
   * the site's org). Pure scope check kept separate from socket plumbing.
   */
  canJoinSite(user: AuthUser, siteId: string, siteOrgId?: string | null): boolean {
    if ((user.siteIds ?? []).includes(siteId)) return true;
    if (siteOrgId && user.orgId && siteOrgId === user.orgId && user.siteIds.length === 0) return true;
    return false;
  }

}
