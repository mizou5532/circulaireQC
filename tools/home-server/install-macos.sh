#!/usr/bin/env bash
set -euo pipefail

# Installeur macOS (LaunchAgent) pour le serveur maison (MacBook Air 2020)
# Exécute l'agent CirculaireQC 2 fois par semaine (dimanche et mercredi à 06:00).

PLIST_ID="com.circulaireqc.regular-prices"
PLIST_PATH="$HOME/Library/LaunchAgents/${PLIST_ID}.plist"
ENV_FILE="$HOME/.circulaireqc-agent.env"
LOG_DIR="$HOME/Library/Logs/CirculaireQC"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENT_SCRIPT="${SCRIPT_DIR}/regular-price-agent.mjs"

if [[ "${1:-}" == "--uninstall" ]]; then
  echo "Désinstallation de ${PLIST_ID}…"
  launchctl unload "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "✓ Tâche automatique supprimée. (Ta clé dans ${ENV_FILE} a été conservée — supprime-la manuellement au besoin.)"
  exit 0
fi

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  echo "❌ Node.js est introuvable. Installe Node.js 20+ (ex. brew install node) puis relance ce script."
  exit 1
fi

mkdir -p "$HOME/Library/LaunchAgents" "$LOG_DIR"

xml_escape() {
  local s="$1"
  s="${s//&/&amp;}"
  s="${s//</&lt;}"
  s="${s//>/&gt;}"
  s="${s//\"/&quot;}"
  s="${s//\'/&apos;}"
  printf '%s' "$s"
}

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Configuration de ta clé CirculaireQC (Réglages → Connexion IA → Clé API) :"
  read -r -p "Adresse du site [https://circulaire-qc.vercel.app] : " SITE_URL
  SITE_URL="${SITE_URL:-https://circulaire-qc.vercel.app}"
  if [[ ! "$SITE_URL" =~ ^https://[^[:space:]]+$ ]]; then
    echo "❌ L'adresse du site doit commencer par https:// (sans espaces) : installation annulée."
    exit 1
  fi
  read -r -s -p "Ta clé API (cqc_…) : " API_KEY
  echo ""
  if [[ ! "$API_KEY" =~ ^cqc_[A-Za-z0-9]+_[A-Za-z0-9_-]{16,}$ ]]; then
    echo "❌ Format de clé API invalide (attendu : cqc_<CODE>_<secret>) : installation annulée."
    exit 1
  fi
  umask 077
  cat > "$ENV_FILE" <<EOF
CIRCULAIREQC_URL=${SITE_URL}
CIRCULAIREQC_API_KEY=${API_KEY}
EOF
  chmod 600 "$ENV_FILE"
  echo "✓ Secrets enregistrés de façon sécuritaire dans ${ENV_FILE} (permissions 600)."
fi

NODE_XML="$(xml_escape "$NODE_BIN")"
AGENT_XML="$(xml_escape "$AGENT_SCRIPT")"
LOG_OUT_XML="$(xml_escape "${LOG_DIR}/regular-prices.log")"
LOG_ERR_XML="$(xml_escape "${LOG_DIR}/regular-prices.err.log")"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${PLIST_ID}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_XML}</string>
    <string>${AGENT_XML}</string>
    <string>--once</string>
  </array>
  <key>StartCalendarInterval</key>
  <array>
    <dict>
      <key>Weekday</key>
      <integer>0</integer>
      <key>Hour</key>
      <integer>6</integer>
      <key>Minute</key>
      <integer>0</integer>
    </dict>
    <dict>
      <key>Weekday</key>
      <integer>3</integer>
      <key>Hour</key>
      <integer>6</integer>
      <key>Minute</key>
      <integer>0</integer>
    </dict>
  </array>
  <key>Nice</key>
  <integer>10</integer>
  <key>LowPriorityIO</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_OUT_XML}</string>
  <key>StandardErrorPath</key>
  <string>${LOG_ERR_XML}</string>
</dict>
</plist>
EOF

launchctl unload "$PLIST_PATH" 2>/dev/null || true
launchctl load "$PLIST_PATH"

echo "✓ Agent installé ! Il tournera automatiquement chaque dimanche et mercredi à 06:00."
echo "  Journaux : ${LOG_DIR}/regular-prices.log"

if [[ "${1:-}" == "--test" ]]; then
  echo "Lancement d'un essai à blanc (--dry-run)…"
  "$NODE_BIN" "$AGENT_SCRIPT" --dry-run --max-targets 5
fi
