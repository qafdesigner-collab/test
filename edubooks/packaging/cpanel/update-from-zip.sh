#!/bin/bash
# Install an update package from the server's command line (CyberPanel → Terminal, as root), e.g. when the
# browser upload cannot get through. Usage:  bash update-from-zip.sh /home/<domain>/edubooks-lms-public_html.zip
set -euo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ZIP="${1:-}"
[ -f "$ZIP" ] || { echo "Give the path of the update zip, e.g.: bash $0 /home/your.domain/edubooks-lms-public_html.zip"; exit 1; }
USER_="$(stat -c %U "$APP")"
cp "$ZIP" "$APP/updates-cli.zip" && chown "$USER_": "$APP/updates-cli.zip"
echo "▶ Checking and installing the update (a safety backup of the database is made first)…"
cd "$APP"
sudo -u "$USER_" env $(grep -E '^(DB_MODE|PG_SUPER_PASSWORD|BACKUP_KEEP)=' .env | sed 's/"//g' | xargs) "$APP/runtime/bin/node" -e '
const u = require("./updater");
u.stage(process.argv[1]).then((i) => { console.log("  new version:", i.build, "· database changes:", i.newDatabaseChanges); return u.apply((l, m) => console.log("  " + m)); })
 .catch((e) => { console.error("✘ " + e.message); process.exit(1); });' "$APP/updates-cli.zip"
echo "▶ Restarting…"; sleep 2
systemctl restart "$(systemctl list-units --type=service --no-legend 'kgate-*' | awk '{print $1}' | head -1)" 2>/dev/null || true
echo "✅ Done. Open the site and check Super admin → Updates for the installed version."
