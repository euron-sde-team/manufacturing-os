#!/bin/sh
# SEED_ON_START=true: seed demo data once the API is up, then keep serving.
# Runs `prisma db seed` in the background; failures are logged, never fatal.
# Default (unset/false): nothing is seeded.
if [ "$SEED_ON_START" = "true" ] && [ "$NODE_ENV" != "test" ]; then
  echo "SEED_ON_START=true: seeding demo data in the background"
  npm --workspace @mos/api run seed >> /tmp/mos-seed-on-start.log 2>&1 &
fi
exec "$@"
