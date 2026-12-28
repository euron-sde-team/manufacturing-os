// Role -> permission map (RBAC). The API enforces these at the route layer
// (requirePermission) and re-checks org/site scope in services. SUPER_ADMIN
// has '*' (all permissions) but is intentionally not involved in ordinary
// production operations — its UI surface is platform administration only.
export const ROLE_PERMISSIONS = {
  SUPER_ADMIN: ['*'],
  ORG_ADMIN: ['org.view', 'org.manage', 'site.view', 'site.manage', 'user.view', 'user.manage',
    'master.view', 'master.manage', 'plan.view', 'plan.create', 'work_order.view', 'work_order.create',
    'work_order.release', 'work_order.hold', 'work_order.complete', 'work_order.close', 'work_order.cancel',
    'inventory.view', 'inventory.receive', 'inventory.reserve', 'inventory.issue', 'inventory.transfer', 'inventory.adjust',
    'shopfloor.view', 'shopfloor.report', 'quality.view', 'quality.inspect', 'quality.approve', 'quality.disposition',
    'costing.view', 'costing.calculate', 'costing.approve', 'analytics.view', 'maintenance.view', 'maintenance.manage'],
  SITE_MANAGER: ['site.view', 'master.view', 'plan.view', 'work_order.view', 'work_order.create', 'work_order.release',
    'work_order.hold', 'work_order.complete', 'work_order.close', 'work_order.cancel', 'inventory.view',
    'shopfloor.view', 'quality.view', 'costing.view', 'analytics.view', 'maintenance.view'],
  PRODUCTION_MANAGER: ['plan.view', 'plan.create', 'plan.approve', 'work_order.view', 'work_order.create', 'work_order.release',
    'work_order.hold', 'work_order.complete', 'work_order.close', 'work_order.cancel', 'master.view', 'shopfloor.view',
    'inventory.view', 'analytics.view'],
  PRODUCTION_PLANNER: ['plan.view', 'plan.create', 'plan.approve', 'work_order.view', 'work_order.create', 'master.view',
    'inventory.view', 'analytics.view'],
  SUPERVISOR: ['work_order.view', 'work_order.hold', 'work_order.complete', 'shopfloor.view', 'shopfloor.report',
    'shopfloor.downtime', 'quality.view', 'inventory.view', 'analytics.view'],
  OPERATOR: ['shopfloor.view', 'shopfloor.report', 'shopfloor.downtime', 'work_order.view'],
  WAREHOUSE_MANAGER: ['inventory.view', 'inventory.receive', 'inventory.reserve', 'inventory.issue', 'inventory.transfer',
    'inventory.adjust', 'master.view', 'work_order.view'],
  STOREKEEPER: ['inventory.view', 'inventory.receive', 'inventory.reserve', 'inventory.issue', 'inventory.transfer', 'work_order.view'],
  QUALITY_MANAGER: ['quality.view', 'quality.inspect', 'quality.approve', 'quality.disposition', 'quality.manage',
    'work_order.view', 'inventory.view', 'analytics.view'],
  QUALITY_INSPECTOR: ['quality.view', 'quality.inspect', 'work_order.view'],
  PROCUREMENT_MANAGER: ['inventory.view', 'inventory.receive', 'master.view'],
  MAINTENANCE_MANAGER: ['maintenance.view', 'maintenance.manage', 'shopfloor.view'],
  COST_ACCOUNTANT: ['costing.view', 'costing.calculate', 'costing.approve', 'inventory.view', 'work_order.view', 'analytics.view'],
  AUDITOR: ['org.view', 'site.view', 'master.view', 'plan.view', 'work_order.view', 'inventory.view', 'shopfloor.view',
    'quality.view', 'costing.view', 'analytics.view', 'audit.view'],
};

export function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role] ?? [];
  return perms.includes('*') || perms.includes(permission);
}
