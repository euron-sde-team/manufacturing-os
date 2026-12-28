// Shared domain vocabulary for ManufacturingOS v2: roles, lifecycle
// transitions, statuses, permissions and tenancy scope helpers.
// Ported from packages/shared-types and packages/permissions (v1, JS);
// this is now the single source of truth for the NestJS API and Next.js web.
export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ORG_ADMIN: 'ORG_ADMIN',
  SITE_MANAGER: 'SITE_MANAGER',
  PRODUCTION_MANAGER: 'PRODUCTION_MANAGER',
  PRODUCTION_PLANNER: 'PRODUCTION_PLANNER',
  SUPERVISOR: 'SUPERVISOR',
  OPERATOR: 'OPERATOR',
  WAREHOUSE_MANAGER: 'WAREHOUSE_MANAGER',
  STOREKEEPER: 'STOREKEEPER',
  QUALITY_MANAGER: 'QUALITY_MANAGER',
  QUALITY_INSPECTOR: 'QUALITY_INSPECTOR',
  PROCUREMENT_MANAGER: 'PROCUREMENT_MANAGER',
  MAINTENANCE_MANAGER: 'MAINTENANCE_MANAGER',
  COST_ACCOUNTANT: 'COST_ACCOUNTANT',
  AUDITOR: 'AUDITOR',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const PRODUCT_TYPES = ['RAW', 'SEMI', 'FINISHED', 'SERVICE'] as const;
export const BOM_STATUSES = ['DRAFT', 'RELEASED', 'OBSOLETE'] as const;
export const ROUTING_STATUSES = ['DRAFT', 'RELEASED', 'OBSOLETE'] as const;
export const PLAN_TYPES = ['MAKE_TO_STOCK', 'MAKE_TO_ORDER', 'REPAIR'] as const;
export const PLAN_STATUSES = ['DRAFT', 'MRP_RUN', 'APPROVED', 'CANCELLED'] as const;
// Plan lifecycle: approve or cancel from DRAFT or after an MRP run; APPROVED
// and CANCELLED are terminal.
export const PLAN_TRANSITIONS: Record<string, readonly string[]> = {
  DRAFT: ['APPROVED', 'CANCELLED'],
  MRP_RUN: ['APPROVED', 'CANCELLED'],
  APPROVED: [],
  CANCELLED: [],
};
export const SUBSCRIPTION_PLANS = ['TRIAL', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'] as const;
export const MACHINE_STATUSES = ['IDLE', 'SETUP', 'RUNNING', 'PAUSED', 'MAINTENANCE', 'BREAKDOWN', 'OFFLINE'] as const;
export const DOWNTIME_CATEGORIES = ['BREAKDOWN', 'SETUP', 'MATERIAL_WAIT', 'MAINTENANCE', 'OPERATOR_BREAK'] as const;
// Work-order lifecycle: only the listed moves are legal.
export const WO_TRANSITIONS: Record<string, readonly string[]> = {
  DRAFT: ['PLANNED', 'CANCELLED'],
  PLANNED: ['RELEASED', 'DRAFT', 'CANCELLED'],
  RELEASED: ['IN_PROGRESS', 'ON_HOLD', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'COMPLETED'],
  ON_HOLD: ['IN_PROGRESS', 'CANCELLED'],
  COMPLETED: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
};
export const DISPOSITIONS = ['ACCEPT', 'REJECT', 'REWORK', 'SCRAP', 'CONDITIONAL_ACCEPT'] as const;
export const INSPECTION_STAGES = ['INCOMING', 'IN_PROCESS', 'FINAL'] as const;
export const INSPECTION_RESULTS = ['PASS', 'FAIL'] as const;

// Role -> permission map (RBAC). SUPER_ADMIN has '*' (all permissions) but is
// intentionally not involved in ordinary production operations: its UI surface
// is platform administration only.
export const ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  SUPER_ADMIN: ['*'],
  ORG_ADMIN: [
    'org.view', 'org.manage', 'site.view', 'site.manage', 'user.view', 'user.manage',
    'master.view', 'master.manage', 'plan.view', 'plan.create', 'work_order.view', 'work_order.create',
    'work_order.release', 'work_order.hold', 'work_order.complete', 'work_order.close', 'work_order.cancel',
    'inventory.view', 'inventory.receive', 'inventory.reserve', 'inventory.issue', 'inventory.transfer', 'inventory.adjust',
    'shopfloor.view', 'shopfloor.report', 'quality.view', 'quality.inspect', 'quality.approve', 'quality.disposition',
    'costing.view', 'costing.calculate', 'costing.approve', 'analytics.view', 'maintenance.view', 'maintenance.manage',
  ],
  SITE_MANAGER: [
    'site.view', 'master.view', 'plan.view', 'work_order.view', 'work_order.create', 'work_order.release',
    'work_order.hold', 'work_order.complete', 'work_order.close', 'work_order.cancel', 'inventory.view',
    'shopfloor.view', 'quality.view', 'costing.view', 'analytics.view', 'maintenance.view',
  ],
  PRODUCTION_MANAGER: [
    'plan.view', 'plan.create', 'plan.approve', 'work_order.view', 'work_order.create', 'work_order.release',
    'work_order.hold', 'work_order.complete', 'work_order.close', 'work_order.cancel', 'master.view', 'shopfloor.view',
    'inventory.view', 'analytics.view',
  ],
  PRODUCTION_PLANNER: ['plan.view', 'plan.create', 'plan.approve', 'work_order.view', 'work_order.create', 'master.view', 'inventory.view', 'analytics.view'],
  SUPERVISOR: ['work_order.view', 'work_order.hold', 'work_order.complete', 'shopfloor.view', 'shopfloor.report', 'shopfloor.downtime', 'quality.view', 'inventory.view', 'analytics.view'],
  OPERATOR: ['shopfloor.view', 'shopfloor.report', 'shopfloor.downtime', 'work_order.view'],
  WAREHOUSE_MANAGER: ['inventory.view', 'inventory.receive', 'inventory.reserve', 'inventory.issue', 'inventory.transfer', 'inventory.adjust', 'master.view', 'work_order.view'],
  STOREKEEPER: ['inventory.view', 'inventory.receive', 'inventory.reserve', 'inventory.issue', 'inventory.transfer', 'work_order.view'],
  QUALITY_MANAGER: ['quality.view', 'quality.inspect', 'quality.approve', 'quality.disposition', 'quality.manage', 'work_order.view', 'inventory.view', 'analytics.view'],
  QUALITY_INSPECTOR: ['quality.view', 'quality.inspect', 'work_order.view'],
  PROCUREMENT_MANAGER: ['inventory.view', 'inventory.receive', 'master.view'],
  MAINTENANCE_MANAGER: ['maintenance.view', 'maintenance.manage', 'shopfloor.view'],
  COST_ACCOUNTANT: ['costing.view', 'costing.calculate', 'costing.approve', 'inventory.view', 'work_order.view', 'analytics.view'],
  AUDITOR: ['org.view', 'site.view', 'master.view', 'plan.view', 'work_order.view', 'inventory.view', 'shopfloor.view', 'quality.view', 'costing.view', 'analytics.view', 'audit.view'],
};

export function hasPermission(role: string, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role] ?? [];
  return perms.includes('*') || perms.includes(permission);
}

// ---- Tenancy scope (ported from apps/api/src/auth.js) ----
// The minimal shape of an authenticated user the scope helpers need.
export interface ScopedUser {
  id: string;
  role: string;
  orgId: string | null;
  siteIds?: string[];
}

export class ScopeError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
  }
}

// Organization isolation: non-super-admin users can only touch records of
// their own org. Super Admin is platform-only and may address any org.
export function scopeOrg(user: ScopedUser, orgId: string): string {
  if (user.role === ROLES.SUPER_ADMIN) return orgId;
  if (!user.orgId || user.orgId !== orgId) {
    throw new ScopeError('Organization access denied', 403, 'ORG_SCOPE_DENIED');
  }
  return orgId;
}

// Site authorization: users with a non-empty siteIds list may only access
// those sites; empty siteIds means all sites in their org.
export function scopeSite(user: ScopedUser, siteId: string): string {
  if (siteId && (user.siteIds ?? []).length > 0 && !(user.siteIds ?? []).includes(siteId)) {
    throw new ScopeError('Site access denied', 403, 'SITE_SCOPE_DENIED');
  }
  return siteId;
}
export function assertSiteAccess(user: ScopedUser, siteId: string): string {
  return scopeSite(user, siteId);
}

export function canViewSite(user: ScopedUser, siteId: string): boolean {
  return (
    user.role === ROLES.SUPER_ADMIN ||
    (user.siteIds ?? []).length === 0 ||
    (user.siteIds ?? []).includes(siteId)
  );
}
