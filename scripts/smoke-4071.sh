#!/usr/bin/env bash
# HTTP smoke: login, full work-order lifecycle, org/site isolation.
# Usage: ./scripts/smoke-4071.sh  (server must be running on PORT=4071)
set -u
B=http://localhost:4071
fail=0
tok() { curl -s -X POST "$B/api/auth/login" -H 'Content-Type: application/json' -d "{\"email\":\"$1\",\"password\":\"$2\"}" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).token)}catch(e){console.log('')}})"; }
jget() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);$1}catch(e){console.log('ERR:'+d.slice(0,120))}})"; }
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 (got $2, want $3)"; fail=1; fi; }

for i in $(seq 1 10); do curl -s -o /dev/null "$B/" && break; sleep 1; done

ADMIN=$(tok admin@alpha.local Alpha@123); check "admin login" "${#ADMIN}" 20
PLANNER=$(tok planner@alpha.local Planner@123); check "planner login" "${#PLANNER}" 20
OPERATOR=$(tok operator@alpha.local Operator@123); check "operator login" "${#OPERATOR}" 20
NASHIK=$(tok nashik@alpha.local Nashik@123); check "nashik login" "${#NASHIK}" 20
SUPER=$(tok superadmin@manufacturingos.local SuperAdmin@123); check "super login" "${#SUPER}" 20
check "bad login" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/api/auth/login" -H 'Content-Type: application/json' -d '{"email":"admin@alpha.local","password":"Wrong@123"}')" 401

PUNE=$(curl -s -H "Authorization: Bearer $ADMIN" "$B/api/sites" | jget "console.log(JSON.parse(d).find(x=>x.code==='PUNE').id)")
NASHIK_SITE=$(curl -s -H "Authorization: Bearer $ADMIN" "$B/api/sites" | jget "console.log(JSON.parse(d).find(x=>x.code==='NASHIK').id)")
FG=$(curl -s -H "Authorization: Bearer $ADMIN" "$B/api/products" | jget "console.log(JSON.parse(d).find(x=>x.code==='FG-1001').id)")
BOM=$(curl -s -H "Authorization: Bearer $ADMIN" "$B/api/boms" | jget "console.log(JSON.parse(d).find(x=>x.status==='RELEASED').id)")
RT=$(curl -s -H "Authorization: Bearer $ADMIN" "$B/api/routings" | jget "console.log(JSON.parse(d).find(x=>x.status==='RELEASED').id)")

# --- Isolation: cross-site (Pune planner creates a Nashik plan) ---
echo -n "cross-site plan: "
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "Authorization: Bearer $PLANNER" -H 'Content-Type: application/json' \
  -d "{\"orgId\":\"org_alpha\",\"siteId\":\"$NASHIK_SITE\",\"productId\":\"$FG\",\"quantity\":5,\"dueDate\":\"2026-12-31\",\"type\":\"MAKE_TO_STOCK\"}" "$B/api/plans" | tee /dev/stderr | grep -q 403 && echo "PASS" || echo "FAIL"
# --- Isolation: super admin sees no production records ---
check "superadmin work-orders empty" "$(curl -s -H "Authorization: Bearer $SUPER" "$B/api/work-orders" | tr -d ' \n')" "[]"
check "superadmin products empty" "$(curl -s -H "Authorization: Bearer $SUPER" "$B/api/products" | tr -d ' \n')" "[]"
check "superadmin overview ok" "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $SUPER" "$B/api/platform/overview")" 200
check "admin overview refused" "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $ADMIN" "$B/api/platform/overview")" 403

# --- Lifecycle: plan -> MRP -> approve ---
PLAN=$(curl -s -X POST -H "Authorization: Bearer $PLANNER" -H 'Content-Type: application/json' \
  -d "{\"orgId\":\"org_alpha\",\"siteId\":\"$PUNE\",\"productId\":\"$FG\",\"quantity\":20,\"dueDate\":\"2026-12-31\",\"type\":\"MAKE_TO_STOCK\"}" "$B/api/plans" | jget "console.log(JSON.parse(d).id ?? 'ERR')")
case "$PLAN" in productionPlans_*) echo "PASS plan created";; *) echo "FAIL plan created (got $PLAN)"; fail=1;; esac
curl -s -X POST -H "Authorization: Bearer $PLANNER" "$B/api/plans/$PLAN/mrp" | jget "console.log(JSON.parse(d).run.status)" | grep -q COMPLETED && echo "PASS mrp run" || echo "FAIL mrp run"
check "plan approve" "$(curl -s -X POST -H "Authorization: Bearer $PLANNER" -H 'Content-Type: application/json' -d '{"to":"APPROVED"}' "$B/api/plans/$PLAN/transition" | jget "console.log(JSON.parse(d).status)")" APPROVED

# --- Lifecycle: work order create -> release -> execute ops -> complete -> close ---
WO=$(curl -s -X POST -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
  -d "{\"orgId\":\"org_alpha\",\"siteId\":\"$PUNE\",\"productId\":\"$FG\",\"bomHeaderId\":\"$BOM\",\"routingId\":\"$RT\",\"quantity\":20,\"dueDate\":\"2026-12-31\"}" "$B/api/work-orders" | jget "console.log(JSON.parse(d).id ?? 'ERR')")
case "$WO" in workOrders_*) echo "PASS wo created";; *) echo "FAIL wo created (got $WO)"; fail=1;; esac
for T in PLANNED RELEASED IN_PROGRESS; do
  check "wo -> $T" "$(curl -s -X POST -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' -d "{\"to\":\"$T\"}" "$B/api/work-orders/$WO/transition" | jget "console.log(JSON.parse(d).status ?? 'ERR')")" "$T"
done
for SEQ in 1 2 3 4 5 6; do
  curl -s -X POST -H "Authorization: Bearer $OPERATOR" "$B/api/work-orders/$WO/operations/$SEQ/start" | jget "console.log(JSON.parse(d).status ?? 'ERR')" | grep -q RUNNING && echo "PASS op $SEQ start" || echo "FAIL op $SEQ start"
  check "op $SEQ report" "$(curl -s -X POST -H "Authorization: Bearer $OPERATOR" -H 'Content-Type: application/json' -d "{\"seq\":$SEQ,\"goodQty\":20,\"rejectedQty\":0,\"reworkQty\":0,\"scrapQty\":0,\"laborHours\":2,\"machineHours\":2}" "$B/api/work-orders/$WO/report" | jget "console.log(JSON.parse(d).seq ?? 'ERR')")" "$SEQ"
  curl -s -X POST -H "Authorization: Bearer $OPERATOR" "$B/api/work-orders/$WO/operations/$SEQ/complete" | jget "console.log(JSON.parse(d).status ?? 'ERR')" | grep -q COMPLETED && echo "PASS op $SEQ complete" || echo "FAIL op $SEQ complete"
done
check "wo -> COMPLETED" "$(curl -s -X POST -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' -d '{"to":"COMPLETED"}' "$B/api/work-orders/$WO/transition" | jget "console.log(JSON.parse(d).status ?? 'ERR')")" COMPLETED
check "wo -> CLOSED" "$(curl -s -X POST -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' -d '{"to":"CLOSED"}' "$B/api/work-orders/$WO/transition" | jget "console.log(JSON.parse(d).status ?? 'ERR')")" CLOSED
check "illegal CLOSED->DRAFT" "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' -d '{"to":"DRAFT"}' "$B/api/work-orders/$WO/transition")" 409

exit $fail
