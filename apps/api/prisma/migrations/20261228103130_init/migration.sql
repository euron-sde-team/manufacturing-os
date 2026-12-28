-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'ORG_ADMIN', 'SITE_MANAGER', 'PRODUCTION_MANAGER', 'PRODUCTION_PLANNER', 'SUPERVISOR', 'OPERATOR', 'WAREHOUSE_MANAGER', 'STOREKEEPER', 'QUALITY_MANAGER', 'QUALITY_INSPECTOR', 'PROCUREMENT_MANAGER', 'MAINTENANCE_MANAGER', 'COST_ACCOUNTANT', 'AUDITOR');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('RAW', 'SEMI', 'FINISHED', 'SERVICE');

-- CreateEnum
CREATE TYPE "BomStatus" AS ENUM ('DRAFT', 'RELEASED', 'OBSOLETE');

-- CreateEnum
CREATE TYPE "PlanType" AS ENUM ('MAKE_TO_STOCK', 'MAKE_TO_ORDER', 'REPAIR');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('DRAFT', 'MRP_RUN', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SubscriptionPlan" AS ENUM ('TRIAL', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "MachineStatus" AS ENUM ('IDLE', 'SETUP', 'RUNNING', 'PAUSED', 'MAINTENANCE', 'BREAKDOWN', 'OFFLINE');

-- CreateEnum
CREATE TYPE "DowntimeCategory" AS ENUM ('BREAKDOWN', 'SETUP', 'MATERIAL_WAIT', 'MAINTENANCE', 'OPERATOR_BREAK');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('DRAFT', 'PLANNED', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkOrderOperationStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'CONSUMED');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "InspectionStage" AS ENUM ('INCOMING', 'IN_PROCESS', 'FINAL');

-- CreateEnum
CREATE TYPE "InspectionStatus" AS ENUM ('PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "NcrStatus" AS ENUM ('OPEN', 'REWORK', 'CLOSED');

-- CreateEnum
CREATE TYPE "Disposition" AS ENUM ('ACCEPT', 'REJECT', 'REWORK', 'SCRAP', 'CONDITIONAL_ACCEPT');

-- CreateEnum
CREATE TYPE "CapaStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CostSheetType" AS ENUM ('ESTIMATE', 'ACTUAL');

-- CreateEnum
CREATE TYPE "CostSheetStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('OPEN', 'PLANNED');

-- CreateEnum
CREATE TYPE "CycleCountStatus" AS ENUM ('MATCHED', 'VARIANCE');

-- CreateEnum
CREATE TYPE "MrpRunStatus" AS ENUM ('COMPLETED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "orgId" TEXT,
    "siteIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "industry" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "status" "OrgStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Site" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Department" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "headId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionLine" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkCenter" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Machine" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "workCenterId" TEXT,
    "status" "MachineStatus" NOT NULL DEFAULT 'IDLE',
    "statusReason" TEXT NOT NULL DEFAULT '',
    "hourlyRate" DECIMAL(14,2) NOT NULL DEFAULT 300,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Machine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ProductType" NOT NULL DEFAULT 'FINISHED',
    "uom" TEXT NOT NULL DEFAULT 'pcs',
    "category" TEXT NOT NULL DEFAULT 'General',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "unitCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "minStock" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "maxStock" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reorderPoint" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BomHeader" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "parentProductId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "revision" TEXT NOT NULL DEFAULT '1.0',
    "status" "BomStatus" NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BomHeader_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BomItem" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "bomHeaderId" TEXT NOT NULL,
    "componentId" TEXT NOT NULL,
    "componentCode" TEXT NOT NULL DEFAULT '',
    "qtyPerParent" DECIMAL(14,4) NOT NULL,
    "scrapPct" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "altComponentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BomItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Routing" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "productId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "revision" TEXT NOT NULL DEFAULT '1.0',
    "status" "BomStatus" NOT NULL DEFAULT 'DRAFT',
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Routing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoutingOperation" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "routingId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "workCenterId" TEXT,
    "machineId" TEXT,
    "setupMinutes" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "cycleMinutes" DECIMAL(10,2) NOT NULL,
    "laborRatePerHour" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "machineRatePerHour" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "qualityCheckpoint" BOOLEAN NOT NULL DEFAULT false,
    "dependsOnSeq" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoutingOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionPlan" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" DECIMAL(14,2) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "type" "PlanType" NOT NULL DEFAULT 'MAKE_TO_STOCK',
    "status" "PlanStatus" NOT NULL DEFAULT 'DRAFT',
    "mrpRunId" TEXT,
    "source" TEXT,
    "sourceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MrpRun" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" DECIMAL(14,2) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "bomHeaderId" TEXT,
    "routingId" TEXT,
    "status" "MrpRunStatus" NOT NULL DEFAULT 'COMPLETED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MrpRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialRequirement" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "mrpRunId" TEXT NOT NULL,
    "componentId" TEXT NOT NULL,
    "componentCode" TEXT NOT NULL DEFAULT '',
    "grossQty" DECIMAL(14,2) NOT NULL,
    "onHand" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reserved" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "available" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "netQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "shortage" BOOLEAN NOT NULL DEFAULT false,
    "level" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "warehouseId" TEXT,
    "productId" TEXT NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "qty" DECIMAL(14,2) NOT NULL,
    "batchNo" TEXT,
    "expiryDate" TIMESTAMP(3),
    "workOrderId" TEXT,
    "reason" TEXT NOT NULL DEFAULT '',
    "userId" TEXT,
    "refType" TEXT,
    "refId" TEXT,
    "unitCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balanceAfter" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "warehouseId" TEXT,
    "productId" TEXT NOT NULL,
    "qty" DECIMAL(14,2) NOT NULL,
    "workOrderId" TEXT,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "reservedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productCode" TEXT NOT NULL DEFAULT '',
    "bomHeaderId" TEXT NOT NULL,
    "bomRevision" TEXT NOT NULL DEFAULT '',
    "routingId" TEXT NOT NULL,
    "routingRevision" TEXT NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,2) NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "startDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "supervisorId" TEXT,
    "goodQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "rejectedQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reworkQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "scrapQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "completedQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "completedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrderOperation" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "workCenterId" TEXT,
    "machineId" TEXT,
    "setupMinutes" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "cycleMinutes" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "status" "WorkOrderOperationStatus" NOT NULL DEFAULT 'PENDING',
    "goodQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "rejectedQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reworkQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "scrapQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "laborHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "machineHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkOrderOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionReport" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "goodQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "rejectedQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reworkQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "scrapQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "laborHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "machineHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "reportedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DowntimeEvent" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "workOrderId" TEXT,
    "category" "DowntimeCategory" NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "startAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "durationMinutes" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "reportedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DowntimeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionPlan" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stage" "InspectionStage" NOT NULL DEFAULT 'IN_PROCESS',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "parameters" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Inspection" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "planId" TEXT NOT NULL,
    "workOrderId" TEXT,
    "batchNo" TEXT,
    "results" JSONB NOT NULL DEFAULT '[]',
    "overall" TEXT NOT NULL DEFAULT 'PASS',
    "inspectedBy" TEXT,
    "status" "InspectionStatus" NOT NULL DEFAULT 'PASSED',
    "ncrId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ncr" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "inspectionId" TEXT,
    "workOrderId" TEXT,
    "productId" TEXT,
    "defect" TEXT NOT NULL DEFAULT '',
    "affectedQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "NcrStatus" NOT NULL DEFAULT 'OPEN',
    "quarantined" BOOLEAN NOT NULL DEFAULT false,
    "disposition" "Disposition",
    "disposedBy" TEXT,
    "approverNote" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ncr_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Capa" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "ncrId" TEXT,
    "problem" TEXT NOT NULL,
    "rootCause" TEXT NOT NULL DEFAULT '',
    "fiveWhys" JSONB NOT NULL DEFAULT '[]',
    "fishbone" JSONB NOT NULL DEFAULT '{}',
    "correctiveAction" TEXT NOT NULL,
    "preventiveAction" TEXT NOT NULL DEFAULT '',
    "ownerId" TEXT,
    "dueDate" TIMESTAMP(3),
    "status" "CapaStatus" NOT NULL DEFAULT 'OPEN',
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "verifiedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Capa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostSheet" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT,
    "workOrderId" TEXT,
    "type" "CostSheetType" NOT NULL,
    "status" "CostSheetStatus" NOT NULL DEFAULT 'DRAFT',
    "material" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "labor" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "machine" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "overhead" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "laborHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "machineHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "scrapQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "goodQty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "variance" JSONB,
    "calculatedBy" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CostSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "orgId" TEXT,
    "siteId" TEXT,
    "actorId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "details" TEXT NOT NULL DEFAULT '',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "plan" "SubscriptionPlan" NOT NULL DEFAULT 'TRIAL',
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIAL',
    "seats" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DomainEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "orgId" TEXT,
    "siteId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "actorId" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DomainEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "leadTimeDays" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesOrder" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "customerId" TEXT,
    "productId" TEXT NOT NULL,
    "productCode" TEXT NOT NULL DEFAULT '',
    "quantity" DECIMAL(14,2) NOT NULL,
    "orderDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "status" "SalesOrderStatus" NOT NULL DEFAULT 'OPEN',
    "planId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CycleCount" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "warehouseId" TEXT,
    "productId" TEXT NOT NULL,
    "expectedQty" DECIMAL(14,2) NOT NULL,
    "countedQty" DECIMAL(14,2) NOT NULL,
    "variance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "CycleCountStatus" NOT NULL,
    "countedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CycleCount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_orgId_idx" ON "User"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_code_key" ON "Organization"("code");

-- CreateIndex
CREATE INDEX "Site_orgId_idx" ON "Site"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "Site_orgId_code_key" ON "Site"("orgId", "code");

-- CreateIndex
CREATE INDEX "Department_orgId_siteId_idx" ON "Department"("orgId", "siteId");

-- CreateIndex
CREATE INDEX "ProductionLine_orgId_siteId_idx" ON "ProductionLine"("orgId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionLine_orgId_siteId_code_key" ON "ProductionLine"("orgId", "siteId", "code");

-- CreateIndex
CREATE INDEX "WorkCenter_orgId_siteId_idx" ON "WorkCenter"("orgId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkCenter_orgId_siteId_code_key" ON "WorkCenter"("orgId", "siteId", "code");

-- CreateIndex
CREATE INDEX "Machine_orgId_siteId_idx" ON "Machine"("orgId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "Machine_orgId_siteId_code_key" ON "Machine"("orgId", "siteId", "code");

-- CreateIndex
CREATE INDEX "Product_orgId_idx" ON "Product"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_orgId_code_key" ON "Product"("orgId", "code");

-- CreateIndex
CREATE INDEX "BomHeader_orgId_parentProductId_idx" ON "BomHeader"("orgId", "parentProductId");

-- CreateIndex
CREATE UNIQUE INDEX "BomHeader_orgId_parentProductId_revision_key" ON "BomHeader"("orgId", "parentProductId", "revision");

-- CreateIndex
CREATE INDEX "BomItem_orgId_idx" ON "BomItem"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "BomItem_bomHeaderId_componentId_key" ON "BomItem"("bomHeaderId", "componentId");

-- CreateIndex
CREATE INDEX "Routing_orgId_productId_idx" ON "Routing"("orgId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "Routing_orgId_productId_revision_key" ON "Routing"("orgId", "productId", "revision");

-- CreateIndex
CREATE INDEX "RoutingOperation_orgId_idx" ON "RoutingOperation"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "RoutingOperation_routingId_seq_key" ON "RoutingOperation"("routingId", "seq");

-- CreateIndex
CREATE INDEX "ProductionPlan_orgId_siteId_idx" ON "ProductionPlan"("orgId", "siteId");

-- CreateIndex
CREATE INDEX "MrpRun_orgId_siteId_idx" ON "MrpRun"("orgId", "siteId");

-- CreateIndex
CREATE INDEX "MaterialRequirement_orgId_mrpRunId_idx" ON "MaterialRequirement"("orgId", "mrpRunId");

-- CreateIndex
CREATE INDEX "Warehouse_orgId_siteId_idx" ON "Warehouse"("orgId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_orgId_siteId_code_key" ON "Warehouse"("orgId", "siteId", "code");

-- CreateIndex
CREATE INDEX "StockMovement_orgId_productId_siteId_idx" ON "StockMovement"("orgId", "productId", "siteId");

-- CreateIndex
CREATE INDEX "StockMovement_orgId_workOrderId_idx" ON "StockMovement"("orgId", "workOrderId");

-- CreateIndex
CREATE INDEX "Reservation_orgId_productId_siteId_idx" ON "Reservation"("orgId", "productId", "siteId");

-- CreateIndex
CREATE INDEX "Reservation_orgId_workOrderId_idx" ON "Reservation"("orgId", "workOrderId");

-- CreateIndex
CREATE INDEX "WorkOrder_orgId_siteId_idx" ON "WorkOrder"("orgId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_orgId_number_key" ON "WorkOrder"("orgId", "number");

-- CreateIndex
CREATE INDEX "WorkOrderOperation_orgId_workOrderId_idx" ON "WorkOrderOperation"("orgId", "workOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrderOperation_workOrderId_seq_key" ON "WorkOrderOperation"("workOrderId", "seq");

-- CreateIndex
CREATE INDEX "ProductionReport_orgId_workOrderId_idx" ON "ProductionReport"("orgId", "workOrderId");

-- CreateIndex
CREATE INDEX "DowntimeEvent_orgId_siteId_idx" ON "DowntimeEvent"("orgId", "siteId");

-- CreateIndex
CREATE INDEX "InspectionPlan_orgId_idx" ON "InspectionPlan"("orgId");

-- CreateIndex
CREATE INDEX "Inspection_orgId_planId_idx" ON "Inspection"("orgId", "planId");

-- CreateIndex
CREATE INDEX "Ncr_orgId_siteId_idx" ON "Ncr"("orgId", "siteId");

-- CreateIndex
CREATE INDEX "Capa_orgId_ncrId_idx" ON "Capa"("orgId", "ncrId");

-- CreateIndex
CREATE INDEX "CostSheet_orgId_workOrderId_idx" ON "CostSheet"("orgId", "workOrderId");

-- CreateIndex
CREATE INDEX "AuditLog_orgId_entityType_entityId_idx" ON "AuditLog"("orgId", "entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_orgId_key" ON "Subscription"("orgId");

-- CreateIndex
CREATE INDEX "DomainEvent_orgId_type_idx" ON "DomainEvent"("orgId", "type");

-- CreateIndex
CREATE INDEX "Vendor_orgId_idx" ON "Vendor"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_orgId_code_key" ON "Vendor"("orgId", "code");

-- CreateIndex
CREATE INDEX "Customer_orgId_idx" ON "Customer"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_orgId_code_key" ON "Customer"("orgId", "code");

-- CreateIndex
CREATE INDEX "SalesOrder_orgId_siteId_idx" ON "SalesOrder"("orgId", "siteId");

-- CreateIndex
CREATE INDEX "CycleCount_orgId_siteId_idx" ON "CycleCount"("orgId", "siteId");
