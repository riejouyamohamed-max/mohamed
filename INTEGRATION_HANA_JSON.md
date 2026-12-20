# Hana JSON integration

- The supplied `server-vpn-hana-pro-vpn-decoded.json` is bundled unchanged at
  `mobile/android/app/src/main/assets/configs/hana-servers.json`.
- Android `HanaServerCatalog` reads all entries from `Servers` and preserves the
  original JSON for each entry, including UDP options, certificate/key fields,
  DNS settings, ports, authentication fields, and CloudFront metadata.
- The source JSON contains 34 server records. Protocol numeric codes are not
  treated as authoritative mappings; the UI/engine must not infer a transport
  solely from an undocumented integer.
- The catalog is metadata/import support, not a claim that all 34 transports
  are connected to a live tunnel engine. The existing SSH and Hysteria code
  remains present. OpenVPN, VLESS, VMess, Trojan, WireGuard, and vendor UDP
  require a verified implementation and server-side compatibility before they
  can be reported as operational.
- No synthetic payload or CloudFront fronting payload is generated. CloudFront
  values are retained as source metadata only. Do not use this catalog to evade
  operator access controls or billing.

## Credential warning

The supplied JSON contains username/password values. Android assets are
extractable from an APK. Replace live credentials and move secrets to an
authenticated backend before distributing a public build.
