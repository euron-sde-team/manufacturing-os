import { PrismaService } from '../prisma/prisma.service';
import { round2, toNumber } from './numerics';

// Port of domain.js stockOnHand / totalReserved / availableQty. Stock is
// derived from the immutable ledger, never stored as an editable field.
export async function stockOnHand(
  prisma: PrismaService,
  orgId: string,
  productId: string,
  siteId?: string | null,
): Promise<number> {
  const rows = await prisma.stockMovement.findMany({
    where: { orgId, productId, ...(siteId ? { siteId } : {}) },
    select: { type: true, qty: true },
  });
  return round2(rows.reduce((sum, m) => sum + (m.type === 'IN' ? toNumber(m.qty) : -toNumber(m.qty)), 0));
}

export async function totalReserved(
  prisma: PrismaService,
  orgId: string,
  productId: string,
  siteId?: string | null,
): Promise<number> {
  const rows = await prisma.reservation.aggregate({
    where: { orgId, productId, status: 'ACTIVE', ...(siteId ? { siteId } : {}) },
    _sum: { qty: true },
  });
  return round2(toNumber(rows._sum.qty));
}

export async function availableQty(
  prisma: PrismaService,
  orgId: string,
  productId: string,
  siteId?: string | null,
): Promise<number> {
  const onHand = await stockOnHand(prisma, orgId, productId, siteId);
  const reserved = await totalReserved(prisma, orgId, productId, siteId);
  return round2(Math.max(0, onHand - reserved));
}
