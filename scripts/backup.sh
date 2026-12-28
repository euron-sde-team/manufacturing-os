#!/bin/sh
# Back up the JSON store (data/db.json) into a timestamped tarball in backups/.
# Usage: ./scripts/backup.sh   (works from any directory; paths resolve to repo root)
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mkdir -p "$ROOT/backups"

if [ ! -f "$ROOT/data/db.json" ]; then
  echo "error: $ROOT/data/db.json not found — start the server once first" >&2
  exit 1
fi

STAMP=$(date +%Y%m%d-%H%M%S)
ARCHIVE="$ROOT/backups/mes-backup-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$ROOT/data" db.json
echo "Wrote $ARCHIVE"
