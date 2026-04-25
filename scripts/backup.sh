#!/bin/sh
# =============================================================================
# VibeMacros — Automated Backup Script
# Runs daily via cron inside the backup container
# =============================================================================

BACKUP_DIR="/backups"
DATA_DIR="/pb_data"
RETAIN_DAYS="${BACKUP_RETAIN_DAYS:-14}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/pocketbase_${TIMESTAMP}.tar.gz"

echo "[backup] Starting VibeMacros backup - ${TIMESTAMP}"

# Create backup directory if it doesn't exist
mkdir -p "${BACKUP_DIR}"

# Create compressed archive of PocketBase data
tar -czf "${BACKUP_FILE}" -C "${DATA_DIR}" .

if [ $? -eq 0 ]; then
  echo "[backup] Backup created: ${BACKUP_FILE}"
  SIZE=$(du -sh "${BACKUP_FILE}" | cut -f1)
  echo "[backup] Size: ${SIZE}"
else
  echo "[backup] ERROR: Backup failed!" >&2
  exit 1
fi

# Prune backups older than RETAIN_DAYS
echo "[backup] Pruning backups older than ${RETAIN_DAYS} days..."
find "${BACKUP_DIR}" -name "pocketbase_*.tar.gz" -mtime "+${RETAIN_DAYS}" -delete
echo "[backup] Pruning complete."

REMAINING=$(find "${BACKUP_DIR}" -name "pocketbase_*.tar.gz" | wc -l)
echo "[backup] Retained backups: ${REMAINING}"
echo "[backup] Done."

# Add cron job: runs at 3am daily
# This file is used by the backup container's crond
cat > /etc/crontabs/root << 'EOF'
0 3 * * * /backup.sh >> /var/log/backup.log 2>&1
EOF
