# YoungBoy VPN — Hana catalogue and engine readiness

## Bundled source

`mobile/android/app/src/main/assets/configs/hana-servers.json` is the complete source JSON copied byte-for-byte from `server-vpn-hana-pro-vpn-decoded.json`. It preserves the root metadata, all 34 `Servers` entries, and all nested fields (`UDP`, `V2ray`, `SlowDNS`, certificates, key flags, ports, credentials, etc.). The Android catalogue reads each server's original JSON object and keeps it available as `rawJson`.

## Protocol code interpretation

The labels and protocol-specific nested fields in this source indicate the following mapping:

| Code | Source family | Android status |
|---:|---|---|
| 0 | OVPN | OpenVPN engine is not integrated in this build |
| 1 | SSH | Existing SSH client is present; server-side parameters still require validation |
| 2 | DNS / SlowDNS | No SlowDNS tunnel engine is integrated |
| 3 | UDP | Proprietary UDP format; server protocol specification is required |
| 4 | V2Ray | No V2Ray/sing-box runtime is integrated |

This mapping is inferred from server labels and fields in the supplied JSON; it is not a vendor protocol specification. The app deliberately does not convert one protocol to another or report a catalogue entry as connected.

## UI

The Servers tab now contains a dropdown with all 34 Hana entries. Selecting one displays its host list, source ports, protocol family, whether credentials exist (values are masked), CloudFront flag, and honest engine-readiness status. This is a catalogue selection only; it does not switch the active VPN tunnel or claim that a missing engine works.

## Existing and missing engines

- SSH: existing `SshPayloadClient` retained.
- Hysteria: existing `HysteriaClient` retained; its binary download/build workflow remains responsible for supplying native executables.
- Tun2Socks: existing native integration retained.
- UDP Request: existing profile form/model is retained, but the proprietary wire protocol is not specified; no fabricated packet protocol is used.
- OpenVPN, SlowDNS, V2Ray/VLESS/VMess/Trojan, WireGuard: not implemented as live tunnel engines in this archive. They must be added using protocol-compliant clients and server-side parameters, not placeholder sockets.

## Security

The supplied JSON contains usernames/passwords and possibly private-key/certificate material. Bundling it in an APK makes those values extractable. Use only accounts you administer and rotate credentials before public distribution. The UI masks credentials but that does not encrypt the bundled asset.

## Validation

CI runs `mobile/scripts/verify-hana-catalog.py` before Android compilation. It verifies the 34 entries, required source fields, and exact equality between the original project-root JSON and the bundled Android asset when the source JSON is present.
