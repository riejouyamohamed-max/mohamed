#!/bin/sh
set -eu

PORT="${PORT:-8080}"
VLESS_WS_PATH="${VLESS_WS_PATH:-/ybws}"
VLESS_UUID="${VLESS_UUID:-}"

# Normalisation du chemin WebSocket
case "$VLESS_WS_PATH" in
  /*) ;;
  *) VLESS_WS_PATH="/$VLESS_WS_PATH" ;;
esac
if [ "${#VLESS_WS_PATH}" -gt 1 ]; then
  VLESS_WS_PATH="${VLESS_WS_PATH%/}"
fi

# Generation automatique d'un UUID si non fourni
if [ -z "$VLESS_UUID" ]; then
  if [ -r /proc/sys/kernel/random/uuid ]; then
    VLESS_UUID="$(cat /proc/sys/kernel/random/uuid)"
  else
    echo "ERREUR: VLESS_UUID manquant."
    exit 1
  fi
  echo "INFO: Aucun VLESS_UUID fourni, UUID genere: $VLESS_UUID"
fi

# Validation basique UUID (8-4-4-4-12) et chemin WS
printf '%s' "$VLESS_UUID" | grep -Eq '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' || {
  echo "ERREUR: VLESS_UUID invalide (format 8-4-4-4-12 attendu)."
  exit 1
}
printf '%s' "$VLESS_WS_PATH" | grep -Eq '^/[a-zA-Z0-9._/-]{1,64}$' || {
  echo "ERREUR: VLESS_WS_PATH invalide."
  exit 1
}
case "$PORT" in
  ''|*[!0-9]*) echo "ERREUR: PORT invalide."; exit 1 ;;
esac

cat > /etc/xray/config.json <<'EOF'
{
  "log": {
    "loglevel": "warning"
  },
  "inbounds": [
    {
      "listen": "127.0.0.1",
      "port": 10086,
      "protocol": "vless",
      "settings": {
        "clients": [
          {
            "id": "__UUID__",
            "level": 0
          }
        ],
        "decryption": "none"
      },
      "streamSettings": {
        "network": "ws",
        "wsSettings": {
          "path": "__WS_PATH__"
        }
      }
    }
  ],
  "outbounds": [
    {
      "protocol": "freedom",
      "settings": {
        "domainStrategy": "UseIPv4"
      },
      "tag": "direct"
    },
    {
      "protocol": "blackhole",
      "tag": "block"
    }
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

sed -i \
  -e "s|__UUID__|${VLESS_UUID}|g" \
  -e "s|__WS_PATH__|${VLESS_WS_PATH}|g" \
  /etc/xray/config.json

cat > /etc/nginx/http.d/default.conf <<'EOF'
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen __PORT__;
    listen [::]:__PORT__;
    server_name _;

    location = /health {
        add_header Content-Type text/plain;
        return 200 "ok\n";
    }

    location = / {
        add_header Content-Type text/plain;
        return 200 "service ready\n";
    }

    location __WS_PATH__ {
        if ($http_upgrade !~* "^websocket$") {
            return 404;
        }
        proxy_pass http://127.0.0.1:10086;
        proxy_http_version 1.1;
        proxy_redirect off;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_connect_timeout 10s;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
        tcp_nodelay on;
    }

    location / {
        return 404;
    }
}
EOF

sed -i \
  -e "s|__PORT__|${PORT}|g" \
  -e "s|__WS_PATH__|${VLESS_WS_PATH}|g" \
  /etc/nginx/http.d/default.conf

nginx -t

echo "Demarrage Xray VLESS-WS sur 127.0.0.1:10086 (chemin: ${VLESS_WS_PATH}) via Nginx port ${PORT}"
/usr/local/bin/xray run -config /etc/xray/config.json &
XRAY_PID=$!

cleanup() {
  kill "$XRAY_PID" 2>/dev/null || true
}
trap cleanup TERM INT EXIT

nginx -g "daemon off;" &
NGINX_PID=$!

wait "$NGINX_PID"
