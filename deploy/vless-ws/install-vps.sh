#!/usr/bin/env bash
set -euo pipefail

# Installeur VLESS WebSocket (Xray-core + Caddy TLS automatique) pour VPS Ubuntu/Debian.
# Usage : sudo bash install-vps.sh <DOMAINE> [CHEMIN_WS] [UUID]
# Exemple : sudo bash install-vps.sh vpn.mondomaine.com /ybws

if [ "$(id -u)" -ne 0 ]; then
  echo "Veuillez lancer ce script avec sudo : sudo bash install-vps.sh <DOMAINE> [CHEMIN_WS] [UUID]"
  exit 1
fi

DOMAIN="${1:-}"
WS_PATH="${2:-/ybws}"
UUID="${3:-}"

if [ -z "$DOMAIN" ]; then
  read -rp "Nom de domaine (pointant vers l'IP de ce VPS) : " DOMAIN
fi
DOMAIN="$(printf '%s' "$DOMAIN" | sed 's|^https\?://||; s|/.*$||' | tr -d '[:space:]')"
if [ -z "$DOMAIN" ]; then
  echo "ERREUR: domaine requis."
  exit 1
fi

case "$WS_PATH" in
  /*) ;;
  *) WS_PATH="/$WS_PATH" ;;
esac
if [ "${#WS_PATH}" -gt 1 ]; then
  WS_PATH="${WS_PATH%/}"
fi
printf '%s' "$WS_PATH" | grep -Eq '^/[a-zA-Z0-9._/-]{1,64}$' || {
  echo "ERREUR: chemin WebSocket invalide (ex: /ybws)."
  exit 1
}

if [ -z "$UUID" ]; then
  if [ -r /proc/sys/kernel/random/uuid ]; then
    UUID="$(cat /proc/sys/kernel/random/uuid)"
  else
    echo "ERREUR: impossible de generer un UUID."
    exit 1
  fi
fi
printf '%s' "$UUID" | grep -Eq '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' || {
  echo "ERREUR: UUID invalide (format 8-4-4-4-12)."
  exit 1
}

echo "[1/4] Installation des dependances (curl, caddy, ufw)..."
apt-get update -y
apt-get install -y curl ca-certificates debian-keyring debian-archive-keyring apt-transport-https gnupg

if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

echo "[2/4] Installation de Xray-core officiel..."
bash -c "$(curl -L https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install

echo "[3/4] Ecriture de la config Xray (/usr/local/etc/xray/config.json) et Caddy (/etc/caddy/Caddyfile)..."
mkdir -p /usr/local/etc/xray
cat > /usr/local/etc/xray/config.json <<EOF
{
  "log": { "loglevel": "warning" },
  "inbounds": [
    {
      "listen": "127.0.0.1",
      "port": 10086,
      "protocol": "vless",
      "settings": {
        "clients": [{ "id": "${UUID}", "level": 0 }],
        "decryption": "none"
      },
      "streamSettings": {
        "network": "ws",
        "wsSettings": { "path": "${WS_PATH}" }
      }
    }
  ],
  "outbounds": [
    { "protocol": "freedom", "tag": "direct" },
    { "protocol": "blackhole", "tag": "block" }
  ],
  "routing": {
    "domainStrategy": "AsIs",
    "rules": [
      {
        "type": "field",
        "ip": [
          "127.0.0.0/8",
          "10.0.0.0/8",
          "172.16.0.0/12",
          "192.168.0.0/16",
          "169.254.0.0/16",
          "100.64.0.0/10",
          "0.0.0.0/8",
          "::1/128",
          "fc00::/7",
          "fe80::/10"
        ],
        "outboundTag": "block"
      }
    ]
  }
}
EOF

cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
    handle ${WS_PATH} {
        reverse_proxy 127.0.0.1:10086
    }
    respond / "ok" 200
    respond 404
}
EOF

if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

echo "[4/4] Demarrage des services xray et caddy..."
systemctl enable --now xray
systemctl restart xray
systemctl enable --now caddy
systemctl restart caddy

ENC_PATH="$(printf '%s' "$WS_PATH" | sed 's|/|%2F|g')"

echo ""
echo "======================================================"
echo "  SERVEUR VLESS WEBSOCKET PRET !"
echo "======================================================"
echo "  Domaine (wsHost) : ${DOMAIN}"
echo "  Chemin (wsPath)  : ${WS_PATH}"
echo "  UUID             : ${UUID}"
echo "  Port             : 443 (TLS automatique via Caddy)"
echo ""
echo "  Lien direct vless:// :"
echo "  vless://${UUID}@${DOMAIN}:443?encryption=none&security=tls&sni=${DOMAIN}&type=ws&host=${DOMAIN}&path=${ENC_PATH}#YoungBoy_VLESS"
echo ""
echo "  Dans YoungBoy VPN -> Mes Configs -> VLESS WebSocket :"
echo "  Renseignez wsHost=${DOMAIN}, wsPath=${WS_PATH}, uuid=${UUID}"
echo "  Si vous placez le domaine derriere Cloudflare (proxy orange),"
echo "  remplacez 'address' par une IP/hote Cloudflare et 'sni' par votre SNI."
echo "======================================================"
