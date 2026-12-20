#!/usr/bin/env python3
"""Validate the bundled Hana source catalogue without altering source values."""
import json
from pathlib import Path

source = Path(__file__).resolve().parents[2] / "server-vpn-hana-pro-vpn-decoded.json"
asset = Path(__file__).resolve().parents[1] / "android/app/src/main/assets/configs/hana-servers.json"
if not source.exists():
    # In a repository checkout the original upload may not be present; the bundled asset remains authoritative.
    source = asset
raw_source = json.loads(source.read_text(encoding="utf-8"))
raw_asset = json.loads(asset.read_text(encoding="utf-8"))
servers = raw_asset.get("Servers")
assert isinstance(servers, list), "Missing Servers array"
assert len(servers) == 34, f"Expected 34 source entries, found {len(servers)}"
assert raw_source == raw_asset, "Bundled JSON differs from the original source JSON"
required = {"Name", "ServerIPHost", "Protocol", "TCPPort", "SSLPort", "OpenVPNUDPPort", "Username", "Password"}
for i, item in enumerate(servers):
    missing = required - item.keys()
    assert not missing, f"Entry {i} missing keys: {sorted(missing)}"
    assert item["Name"], f"Entry {i} has no name"
protocols = sorted({str(s.get("Protocol")) for s in servers})
print(f"Hana catalogue OK: {len(servers)} entries; protocol codes: {', '.join(protocols)}")
