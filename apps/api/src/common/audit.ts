import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';

// Port of domain.js audit(): every state-changing action leaves an
// AuditLog row so transitions are traceable after the fact.
export interface AuditEntry {
  orgId?: string | null;
  siteId?: string | null;
  actorId?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  details?: string;
}

export async function audit(
  prisma: PrismaService,
  user: AuthUser | null,
  entry: AuditEntry,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      orgId: entry.orgId ?? user?.orgId ?? null,
      siteId: entry.siteId ?? null,
      actorId: entry.actorId ?? user?.id ?? null,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      fromStatus: entry.fromStatus ?? null,
      toStatus: entry.toStatus ?? null,
      details: entry.details ?? '',
    },
  });
}
