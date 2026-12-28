import type { Role } from '@mos/shared';

// What the JWT carries. No password, no secrets, nothing a caller can abuse.
export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: Role;
  orgId: string | null;
  siteIds: string[];
  exp?: number;
  iat?: number;
}

// The authenticated principal attached to req.user by AuthGuard.
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  orgId: string | null;
  siteIds: string[];
  active: boolean;
}

export function toAuthUser(payload: JwtPayload): AuthUser {
  return {
    id: payload.sub,
    email: payload.email,
    name: payload.name,
    role: payload.role,
    orgId: payload.orgId,
    siteIds: payload.siteIds ?? [],
    active: true,
  };
}
