FROM alpine:3.20

RUN apk add --no-cache ca-certificates curl nginx unzip tzdata

# Installe Xray-core officiel (amd64 / arm64)
RUN ARCH="$(uname -m)" && \
    case "$ARCH" in \
      x86_64)  XRAY_ARCH="64" ;; \
      aarch64) XRAY_ARCH="arm64-v8a" ;; \
      *) echo "Architecture non supportee: $ARCH" && exit 1 ;; \
    esac && \
    curl -fsSL "https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-${XRAY_ARCH}.zip" -o /tmp/xray.zip && \
    unzip -q /tmp/xray.zip -d /tmp/xray && \
    install -m 755 /tmp/xray/xray /usr/local/bin/xray && \
    rm -rf /tmp/xray /tmp/xray.zip && \
    mkdir -p /etc/xray /run/nginx

ENV PORT=8080
ENV VLESS_WS_PATH=/ybws

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 8080
CMD ["/entrypoint.sh"]
