#!/usr/bin/env python3
"""
Envoie un heartbeat YB1 signé HMAC-SHA256 vers YoungBoy Engine (UDP ou HTTP /api/vpn/heartbeat).
Bibliothèque standard uniquement (aucune dépendance externe).

Exemples :
  python3 scripts/send_heartbeat.py --user danaelssh-test1 --session sessA --seq 1 --rx 800000 --tx 400000 --udp-port 41234
  python3 scripts/send_heartbeat.py --user danaelssh-test1 --session sessA --seq 2 --rx 2000000 --tx 1500000 --http-url http://127.0.0.1:3000/api/vpn/heartbeat
"""

import argparse
import hashlib
import hmac
import json
import os
import socket
import sys
import time
import urllib.error
import urllib.request
import uuid


def resolve_secret(cli_secret: str) -> str:
    if cli_secret:
        return cli_secret.strip()
    env_sec = os.environ.get("SUPERVISION_SECRET", "").strip()
    if env_sec:
        return env_sec
    candidates = [
        os.path.join(os.getcwd(), "data", ".supervision_secret"),
        os.path.join(os.getcwd(), ".supervision_secret"),
        os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", ".supervision_secret"),
    ]
    for path in candidates:
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8") as fh:
                val = fh.read().strip()
                if val:
                    return val
    raise RuntimeError("Secret de supervision introuvable (--secret, SUPERVISION_SECRET ou data/.supervision_secret).")


def sign_yb1(
    *,
    event_id: str,
    seq: int,
    ts: int,
    ev_type: str,
    server_id: str,
    ssh_user: str,
    session_id: str,
    rx_bytes: int,
    tx_bytes: int,
    secret: str,
) -> str:
    canonical = "|".join([
        event_id,
        str(seq),
        str(ts),
        ev_type,
        server_id,
        ssh_user,
        session_id,
        str(rx_bytes),
        str(tx_bytes),
    ])
    return hmac.new(secret.encode("utf-8"), canonical.encode("utf-8"), hashlib.sha256).hexdigest()


def build_yb1_line(
    *,
    event_id: str,
    seq: int,
    ts: int,
    ev_type: str,
    server_id: str,
    ssh_user: str,
    session_id: str,
    rx_bytes: int,
    tx_bytes: int,
    sig: str,
    remote_ip: str = "",
    platform: str = "",
    engine: str = "",
    server_host: str = "",
) -> str:
    fields = [
        "YB1",
        event_id,
        str(seq),
        str(ts),
        ev_type,
        server_id,
        ssh_user,
        session_id,
        str(rx_bytes),
        str(tx_bytes),
        sig,
        remote_ip,
        platform,
        engine,
        server_host,
    ]
    return "|".join(fields)


def send_udp(host: str, port: int, line: str) -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.sendto(line.encode("utf-8"), (host, port))
    finally:
        sock.close()


def send_http(url: str, payload: dict, raw_yb1: bool = False, raw_line: str = "") -> tuple[int, str]:
    if raw_yb1:
        data = raw_line.encode("utf-8")
        headers = {"Content-Type": "text/plain; charset=utf-8"}
    else:
        data = json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json"}
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as err:
        return err.code, err.read().decode("utf-8", errors="replace")


def main() -> int:
    parser = argparse.ArgumentParser(description="Envoyer un heartbeat YB1 signé à YoungBoy Engine.")
    parser.add_argument("--user", required=True, help="Nom d'utilisateur SSH ou UDP")
    parser.add_argument("--session", default="sess-1", help="Identifiant de session (sessionId)")
    parser.add_argument("--rx", type=int, default=0, help="Octets reçus cumulés de la session")
    parser.add_argument("--tx", type=int, default=0, help="Octets envoyés cumulés de la session")
    parser.add_argument("--seq", type=int, default=1, help="Numéro de séquence monotone")
    parser.add_argument("--type", dest="ev_type", choices=["connect", "heartbeat", "usage", "disconnect"], default="heartbeat")
    parser.add_argument("--event-id", default="", help="eventId unique (auto-généré si omis)")
    parser.add_argument("--ts", type=int, default=0, help="Timestamp Unix en secondes")
    parser.add_argument("--server-id", default="danael-edge-01")
    parser.add_argument("--server-host", default="")
    parser.add_argument("--remote-ip", default="")
    parser.add_argument("--platform", default="android")
    parser.add_argument("--engine", default="ssh_payload")
    parser.add_argument("--secret", default="")
    parser.add_argument("--udp-host", default="127.0.0.1")
    parser.add_argument("--udp-port", type=int, default=int(os.environ.get("UDP_SUPERVISION_PORT", "41234")))
    parser.add_argument("--http-url", default="")
    parser.add_argument("--raw-http", action="store_true", help="Envoyer le texte brut YB1|... en HTTP")
    parser.add_argument("--transport", choices=["udp", "http", "both"], default="")
    args = parser.parse_args()

    secret = resolve_secret(args.secret)
    ts = args.ts if args.ts > 0 else int(time.time())
    event_id = args.event_id.strip() or f"hb-{uuid.uuid4().hex[:12]}"
    rx = max(0, args.rx)
    tx = max(0, args.tx)

    sig = sign_yb1(
        event_id=event_id,
        seq=args.seq,
        ts=ts,
        ev_type=args.ev_type,
        server_id=args.server_id,
        ssh_user=args.user,
        session_id=args.session,
        rx_bytes=rx,
        tx_bytes=tx,
        secret=secret,
    )
    line = build_yb1_line(
        event_id=event_id,
        seq=args.seq,
        ts=ts,
        ev_type=args.ev_type,
        server_id=args.server_id,
        ssh_user=args.user,
        session_id=args.session,
        rx_bytes=rx,
        tx_bytes=tx,
        sig=sig,
        remote_ip=args.remote_ip,
        platform=args.platform,
        engine=args.engine,
        server_host=args.server_host,
    )
    payload = {
        "eventId": event_id,
        "seq": args.seq,
        "ts": ts,
        "type": args.ev_type,
        "serverId": args.server_id,
        "serverHost": args.server_host or None,
        "sshUsername": args.user,
        "sessionId": args.session,
        "remoteIp": args.remote_ip or None,
        "platform": args.platform,
        "engine": args.engine,
        "rxBytes": rx,
        "txBytes": tx,
        "signature": sig,
    }

    transport = args.transport or ("http" if args.http_url else "udp")
    if transport in ("udp", "both"):
        send_udp(args.udp_host, args.udp_port, line)
        print(f"[UDP] Envoyé vers {args.udp_host}:{args.udp_port} -> user={args.user} seq={args.seq} rx={rx} tx={tx}")
    if transport in ("http", "both"):
        url = args.http_url or "http://127.0.0.1:3000/api/vpn/heartbeat"
        status, body = send_http(url, payload, raw_yb1=args.raw_http, raw_line=line)
        print(f"[HTTP {status}] {url} -> {body}")
        if status >= 400:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
