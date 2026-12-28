import { Prisma } from '@prisma/client';
import { badRequest } from './errors';

// Quantities and money cross the Prisma boundary as Decimal. round2 is the
// same 2-decimal rounding the v1 validation helpers used; Decimals are
// converted once at the service boundary so responses stay JSON numbers.
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toNumber(value: Prisma.Decimal | number | { toNumber(): number } | null | undefined): number {
  if (value == null) return 0;
  return typeof value === 'number' ? value : value.toNumber();
}

export function toDecimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(round2(value));
}

export function numField(
  value: unknown,
  field: string,
  opts: { positive?: boolean; min?: number } = {},
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw badRequest(`${field} must be a number`);
  if (opts.positive && n <= 0) throw badRequest(`${field} must be positive`);
  if (opts.min != null && n < opts.min) throw badRequest(`${field} must be at least ${opts.min}`);
  return n;
}
