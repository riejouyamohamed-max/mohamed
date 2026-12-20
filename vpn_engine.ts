import crypto from 'node:crypto';
import net from 'node:net';
import { Client as Ssh2Client } from 'ssh2';
import type { Express, Request, Response } from 'express';
import {
  DEFAULT_BACKEND_HOST,
  DEFAULT_DISTRIBUTION_HOST,
  DEFAULT_FRONT_HOST,
  DEFAULT_PAYLOAD_TEMPLATE,
  DEFAULT_SSH_HOST,
  RETENTION_DAYS,
  SSH_HOST_PRESETS,
  buildTunnelPayload,
  isValidHostname,
  normalizeSshHost,
  type DanaelAccountLike,
  type UserRole,
  type YbProfile,
  type YbUser,
  YoungBoyManager,
} from './youngboy_module.js';
import {
  parseYb1Packet,
  type SignedSupervisionPacket,
  type SupervisionEngine,
} from './supervision_engine.js';
import {
  loadWrgBundle,
  normalizeWrgBundle,
  probeServerAndTweak,
  validateAndSaveWrgBundle,
  type WrgRelayConfig,
} from './catalog_service.js';

export interface SpeedBoostConfig {
  enabled: boolean;
  tcpNoDelay: boolean;
  recvBufferBytes: number;
  sendBufferBytes: number;
  sshWindowSize: number;
  sshPacketSize: number;
  keepAliveIntervalSec: number;
  keepAliveMaxMissed: number;
  multiStreamProbes: number;
  autoSwitchThresholdPct: number;
}

export const DEFAULT_SPEED_BOOST: SpeedBoostConfig = {
  enabled: true,
  tcpNoDelay: true,
  recvBufferBytes: 262_144,
  sendBufferBytes: 262_144,
  sshWindowSize: 2_097_152,
  sshPacketSize: 32_768,
  keepAliveIntervalSec: 20,
  keepAliveMaxMissed: 3,
  multiStreamProbes: 2,
  autoSwitchThresholdPct: 35,
};

export interface SmartServerMetrics {
  key: string;
  name: string;
  city: string;
  domain: string;
  port: number;
  available: boolean;
  reachable: boolean;
  quota_available: boolean;
  latency_ms: number | null;
  min_latency_ms: number | null;
  jitter_ms: number | null;
  stability_pct: number;
  mbps: number | null;
  speed_score: number;
  quality_label: 'Excellent' | 'Bon' | 'Moyen' | 'Saturé' | 'Hors ligne';
  recommended: boolean;
  selection_reason: string;
  error?: string;
}

export type VpnProtocolMode = 'ssh_payload' | 'udp_custom' | 'ssh_udp' | 'hysteria2' | 'hysteria1' | 'wrg';

export interface WrgTunnelConfig {
  relayId: number;
  label: string;
  displayName: string;
  country: string;
  flag: string;
  privateKey: string;
  address: string;
  serverPublicKey: string;
  endpointHost: string;
  endpointPort: number;
  wsPath: string;
  hostHeader: string;
  dns: string;
}

export interface UdpTunnelConfig {
  enabled: boolean;
  protocolMode: VpnProtocolMode;
  udpPort: number;
  portHopping: string;
  obfsType: 'salamander' | 'none';
  obfsPassword: string;
  intervalSec: number;
  bufferKb: number;
  mtu: number;
  upMbps: number;
  downMbps: number;
  badVpnPort: number;
  dnsUdpForward: boolean;
}

export const DEFAULT_UDP_CONFIG: UdpTunnelConfig = {
  enabled: false,
  protocolMode: 'ssh_payload',
  udpPort: 36712,
  portHopping: '20000-50000',
  obfsType: 'salamander',
  obfsPassword: '',
  intervalSec: 15,
  bufferKb: 256,
  mtu: 1400,
  upMbps: 30,
  downMbps: 100,
  badVpnPort: 7300,
  dnsUdpForward: true,
};

export interface OfflineVpnPayload {
  v: 1;
  mode: 'offline';
  label: string;
  sshhost: string;
  port: number;
  sshuser: string;
  sshpass: string;
  front: string;
  distribution: string;
  backend: string;
  payload: string;
  fallbackHosts: string[];
  boost: SpeedBoostConfig;
  protocolMode?: VpnProtocolMode;
  udpConfig?: UdpTunnelConfig;
  smartSwitch: boolean;
  expiresAt: number;
}

export interface OnlineVpnToken {
  v: 1;
  mode: 'online';
  profileId?: number;
  accountId?: number;
  ownerId?: number;
  serverUrl: string;
  expiresAt: number;
  nonce: string;
  sig: string;
}

export interface ParsedVpnConfig {
  sourceFormat: 'npvs' | 'dark' | 'ybvpn-offline' | 'ybvpn-online' | 'udp-custom' | 'hysteria2' | 'hysteria1' | 'wrg-json' | 'wrg-uri';
  label: string;
  app: 'npvs' | 'dark';
  sshhost: string;
  port: number;
  sshuser: string;
  sshpass: string;
  front: string;
  distribution: string;
  backend: string;
  payloadTemplate: string;
  protocolMode?: VpnProtocolMode;
  udpConfig?: UdpTunnelConfig;
  wrgConfig?: WrgTunnelConfig;
  expiresAt?: number;
  onlineToken?: OnlineVpnToken;
}

export interface VpnConnectionRecord {
  sessionId: string;
  userId: number;
  username: string;
  role: UserRole;
  platform: 'android' | 'ios' | 'desktop';
  deviceName: string;
  appVersion: string;
  serverKey: string;
  serverName: string;
  sshHost: string;
  status: 'connected' | 'reconnecting' | 'disconnected';
  pingMs: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  rxBytes: number;
  txBytes: number;
  failoverCount: number;
  boostEnabled: boolean;
  connectedAt: number;
  lastHeartbeatAt: number;
  disconnectedAt?: number | null;
}

export function scoreServerPerformance(raw: Record<string, any>, targetSamples = 2): SmartServerMetrics {
  const available = Boolean(raw.available);
  const reachable = Boolean(raw.reachable ?? available);
  const quotaAvailable = Boolean(raw.quota_available ?? true);
  const latency = raw.latency_ms != null && Number.isFinite(Number(raw.latency_ms)) ? Number(raw.latency_ms) : null;
  const minLatency = raw.min_latency_ms != null && Number.isFinite(Number(raw.min_latency_ms)) ? Number(raw.min_latency_ms) : latency;
  const samples: number[] = Array.isArray(raw.latency_samples) ? raw.latency_samples.map(Number).filter(Number.isFinite) : [];
  const jitter =
    samples.length >= 2
      ? Math.round((Math.max(...samples) - Math.min(...samples)) * 100) / 100
      : raw.jitter_ms != null
        ? Number(raw.jitter_ms)
        : 0;
  const stabilityPct =
    raw.stability_pct != null
      ? Number(raw.stability_pct)
      : samples.length > 0
        ? Math.round((samples.length / Math.max(1, targetSamples)) * 1000) / 10
        : available
          ? 100
          : 0;
  const mbps = raw.mbps != null && Number.isFinite(Number(raw.mbps)) ? Math.max(0, Number(raw.mbps)) : null;

  let speedScore = 0;
  if (available && reachable && latency != null) {
    // 55% real throughput (never confuse low ping with high speed), 25% stability/jitter, 20% latency
    const effectiveMbps = mbps != null ? mbps : 8;
    const throughputScore = Math.min(1, effectiveMbps / 50) * 55;
    const stabilityScore = (Math.max(0, Math.min(100, stabilityPct)) / 100) * 18;
    const jitterBonus = Math.max(0, 1 - Math.min(150, jitter) / 150) * 7;
    const latencyScore = Math.max(0, 1 - Math.min(800, latency) / 800) * 20;
    speedScore = Math.round((throughputScore + stabilityScore + jitterBonus + latencyScore) * 100) / 100;
  }

  let qualityLabel: SmartServerMetrics['quality_label'] = 'Hors ligne';
  if (available) {
    if (speedScore >= 72) qualityLabel = 'Excellent';
    else if (speedScore >= 52) qualityLabel = 'Bon';
    else if (speedScore >= 32) qualityLabel = 'Moyen';
    else qualityLabel = 'Saturé';
  }

  const reasonParts: string[] = [];
  if (mbps != null) reasonParts.push(`Débit réel ${mbps} Mbps`);
  if (latency != null) reasonParts.push(`Ping ${latency} ms`);
  if (available) reasonParts.push(`Stabilité ${stabilityPct}%`);
  else if (raw.error) reasonParts.push(String(raw.error));

  return {
    key: String(raw.key || ''),
    name: String(raw.name || raw.key || 'Serveur'),
    city: String(raw.city || ''),
    domain: String(raw.domain || ''),
    port: Number(raw.port || 443),
    available,
    reachable,
    quota_available: quotaAvailable,
    latency_ms: latency,
    min_latency_ms: minLatency,
    jitter_ms: jitter,
    stability_pct: stabilityPct,
    mbps,
    speed_score: speedScore,
    quality_label: qualityLabel,
    recommended: false,
    selection_reason: reasonParts.join(' · ') || 'Indisponible',
    error: raw.error ? String(raw.error) : undefined,
  };
}

export function rankSmartServers(rawServers: Array<Record<string, any>>, targetSamples = 2): SmartServerMetrics[] {
  const scored = rawServers.map((s) => scoreServerPerformance(s, targetSamples));
  scored.sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    return b.speed_score - a.speed_score;
  });
  scored.forEach((s, idx) => {
    s.recommended = idx === 0 && s.available;
  });
  return scored;
}

export function buildOfflineImportCodeFromProfile(
  profile: YbProfile,
  decryptSecret: (enc: string) => string
): string {
  const sshpass = decryptSecret(profile.sshpassEnc);
  const payload = buildTunnelPayload(
    profile.front,
    profile.distribution,
    profile.backend,
    profile.sshhost,
    profile.payloadTemplate || DEFAULT_PAYLOAD_TEMPLATE
  );
  const obj: OfflineVpnPayload = {
    v: 1,
    mode: 'offline',
    label: profile.label,
    sshhost: profile.sshhost,
    port: profile.port,
    sshuser: profile.sshuser,
    sshpass,
    front: profile.front,
    distribution: profile.distribution,
    backend: profile.backend,
    payload,
    fallbackHosts: Array.from(new Set([profile.sshhost, ...SSH_HOST_PRESETS])),
    boost: DEFAULT_SPEED_BOOST,
    smartSwitch: true,
    expiresAt: profile.expires,
  };
  return `ybvpn://offline/${Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')}`;
}

export function buildOfflineImportCodeFromAccount(
  acc: DanaelAccountLike,
  sshHostOverride?: string
): string {
  const sshhost = normalizeSshHost(sshHostOverride);
  const distribution = isValidHostname(acc.server_address) ? acc.server_address : DEFAULT_DISTRIBUTION_HOST;
  const backend = DEFAULT_BACKEND_HOST;
  const portMatch = String(acc.port || '80').match(/\d+/);
  const port = portMatch ? Number(portMatch[0]) : 80;
  const payload = buildTunnelPayload(sshhost, distribution, backend, sshhost, DEFAULT_PAYLOAD_TEMPLATE);
  const expiresAt = Number((acc as any).expires_at_ms || Date.now() + RETENTION_DAYS * 86_400_000);
  const obj: OfflineVpnPayload = {
    v: 1,
    mode: 'offline',
    label: acc.full_username,
    sshhost,
    port,
    sshuser: acc.full_username,
    sshpass: acc.password,
    front: sshhost,
    distribution,
    backend,
    payload,
    fallbackHosts: Array.from(new Set([sshhost, ...SSH_HOST_PRESETS])),
    boost: DEFAULT_SPEED_BOOST,
    protocolMode: 'ssh_payload',
    smartSwitch: true,
    expiresAt,
  };
  return `ybvpn://offline/${Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')}`;
}

function getSigningKey(): Buffer {
  const raw =
    (process.env.SESSION_SECRET || '').trim() ||
    (process.env.DATA_KEY || '').trim() ||
    'ybvpn-ephemeral-signing-fallback';
  return crypto.createHash('sha256').update(raw).digest();
}

export function buildOnlineImportCode(params: {
  profileId?: number;
  accountId?: number;
  ownerId?: number;
  serverUrl: string;
  expiresAt: number;
}): string {
  const nonce = crypto.randomBytes(8).toString('hex');
  const body = {
    v: 1 as const,
    mode: 'online' as const,
    profileId: params.profileId,
    accountId: params.accountId,
    ownerId: params.ownerId,
    serverUrl: String(params.serverUrl || '').trim().replace(/\/+$/, ''),
    expiresAt: params.expiresAt,
    nonce,
  };
  const canonical = JSON.stringify(body);
  const sig = crypto.createHmac('sha256', getSigningKey()).update(canonical).digest('hex');
  const token: OnlineVpnToken = { ...body, sig };
  return `ybvpn://online/${Buffer.from(JSON.stringify(token), 'utf8').toString('base64url')}`;
}

export function verifyOnlineImportCode(rawCode: string): OnlineVpnToken {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed.startsWith('ybvpn://online/')) {
    throw new Error('Format de code online invalide (attendu : ybvpn://online/...).');
  }
  const b64 = trimmed.slice('ybvpn://online/'.length);
  const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as OnlineVpnToken;
  if (!parsed || parsed.v !== 1 || parsed.mode !== 'online' || !parsed.sig || !parsed.nonce) {
    throw new Error('Jeton code online corrompu.');
  }
  const { sig, ...unsigned } = parsed;
  const expectedSig = crypto.createHmac('sha256', getSigningKey()).update(JSON.stringify(unsigned)).digest('hex');
  const a = Buffer.from(String(sig), 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('Signature du code online invalide.');
  }
  if (parsed.expiresAt && parsed.expiresAt <= Date.now()) {
    throw new Error('Ce code online est expiré.');
  }
  return parsed;
}

function extractHostAndBackendFromPayload(payload: string): { distribution?: string; backend?: string; front?: string } {
  const frontMatch = payload.match(/Host:\s*([^\r\n\[]+)\[crlf\]\[crlf\]/i);
  const distMatch = payload.match(/Host:\s*([a-z0-9.-]+\.cloudfront\.net)/i) || payload.match(/GET \/tieme[^\r\n]*\[crlf\]Host:\s*([^\r\n\[]+)/i);
  const backendMatch = payload.match(/Backend:\s*([^\r\n\[]+)/i);
  return {
    front: frontMatch?.[1]?.trim(),
    distribution: distMatch?.[1]?.trim(),
    backend: backendMatch?.[1]?.trim(),
  };
}

export function parseImportedConfig(rawInput: string): ParsedVpnConfig {
  const text = String(rawInput || '').trim();
  if (!text) throw new Error('Contenu de configuration vide.');

  if (text.startsWith('ybvpn://online/')) {
    const token = verifyOnlineImportCode(text);
    return {
      sourceFormat: 'ybvpn-online',
      label: `Online #${token.profileId || token.accountId || ''}`,
      app: 'npvs',
      sshhost: DEFAULT_SSH_HOST,
      port: 80,
      sshuser: '',
      sshpass: '',
      front: DEFAULT_FRONT_HOST,
      distribution: DEFAULT_DISTRIBUTION_HOST,
      backend: DEFAULT_BACKEND_HOST,
      payloadTemplate: DEFAULT_PAYLOAD_TEMPLATE,
      expiresAt: token.expiresAt,
      onlineToken: token,
    };
  }

  if (text.startsWith('ybvpn://offline/')) {
    const payloadJson = JSON.parse(
      Buffer.from(text.slice('ybvpn://offline/'.length), 'base64url').toString('utf8')
    ) as OfflineVpnPayload;
    if (!payloadJson?.sshhost || !payloadJson?.sshuser || !payloadJson?.sshpass) {
      throw new Error('Code offline incomplet (identifiants SSH/UDP manquants).');
    }
    return {
      sourceFormat: 'ybvpn-offline',
      label: String(payloadJson.label || payloadJson.sshuser),
      app: 'npvs',
      sshhost: normalizeSshHost(payloadJson.sshhost),
      port: Number(payloadJson.port || 80),
      sshuser: String(payloadJson.sshuser),
      sshpass: String(payloadJson.sshpass),
      front: String(payloadJson.front || payloadJson.sshhost),
      distribution: String(payloadJson.distribution || DEFAULT_DISTRIBUTION_HOST),
      backend: String(payloadJson.backend || DEFAULT_BACKEND_HOST),
      payloadTemplate: String(payloadJson.payload || DEFAULT_PAYLOAD_TEMPLATE),
      protocolMode: payloadJson.protocolMode || payloadJson.udpConfig?.protocolMode || 'ssh_payload',
      udpConfig: payloadJson.udpConfig,
      expiresAt: payloadJson.expiresAt,
    };
  }

  if (text.startsWith('udpcustom://') || text.startsWith('hysteria2://') || text.startsWith('hysteria://')) {
    const isHys2 = text.startsWith('hysteria2://');
    const isHys1 = text.startsWith('hysteria://');
    const normalizedScheme = isHys2
      ? `https://${text.slice('hysteria2://'.length)}`
      : isHys1
        ? `https://${text.slice('hysteria://'.length)}`
        : `https://${text.slice('udpcustom://'.length)}`;
    // Handle multi-port authorities such as host:443,20000-50000
    const [beforeQuery, afterQuery = ''] = normalizedScheme.split('?');
    const [authorityRaw, ...restPath] = beforeQuery.slice('https://'.length).split('/');
    const atIdx = authorityRaw.lastIndexOf('@');
    const authPart = atIdx >= 0 ? authorityRaw.slice(0, atIdx) : '';
    const hostPortPart = atIdx >= 0 ? authorityRaw.slice(atIdx + 1) : authorityRaw;
    const colonIdx = hostPortPart.lastIndexOf(':');
    const rawHost = colonIdx >= 0 ? hostPortPart.slice(0, colonIdx) : hostPortPart;
    const portChunk = colonIdx >= 0 ? hostPortPart.slice(colonIdx + 1) : isHys2 || isHys1 ? '443' : '36712';
    const [primaryPortStr, hoppingFromAuth = ''] = portChunk.split(',');
    const udpPort = Math.max(1, Math.min(65535, Number(primaryPortStr || (isHys2 || isHys1 ? 443 : 36712))));

    const [queryRaw, hashRaw = ''] = afterQuery.split('#');
    const params = new URLSearchParams(queryRaw || '');
    const colonAuthIdx = authPart.indexOf(':');
    const parsedUser =
      colonAuthIdx >= 0
        ? decodeURIComponent(authPart.slice(0, colonAuthIdx))
        : decodeURIComponent(params.get('user') || 'yb-udp');
    const parsedPass =
      colonAuthIdx >= 0
        ? decodeURIComponent(authPart.slice(colonAuthIdx + 1))
        : decodeURIComponent(authPart || params.get('auth') || '');
    const cleanHost = rawHost.trim() || DEFAULT_SSH_HOST;
    const label = hashRaw ? decodeURIComponent(hashRaw) : `UDP-${cleanHost}`;
    const modeParam = (params.get('mode') || '') as VpnProtocolMode;
    const protocolMode: VpnProtocolMode =
      modeParam === 'udp_custom' || modeParam === 'ssh_udp' || modeParam === 'hysteria2' || modeParam === 'hysteria1'
        ? modeParam
        : isHys2
          ? 'hysteria2'
          : isHys1
            ? 'hysteria1'
            : 'udp_custom';
    const sshPort = Math.max(1, Math.min(65535, Number(params.get('sshport') || 80)));
    const portHopping = params.get('mport') || hoppingFromAuth || '20000-50000';
    const obfsPassword = params.get('obfs-password') || params.get('obfsParam') || '';
    const obfsType: 'salamander' | 'none' =
      (params.get('obfs') && params.get('obfs') !== 'none') || obfsPassword ? 'salamander' : 'none';
    const intervalSec = Math.max(1, Math.min(120, Number(params.get('interval') || 15)));
    const bufferKb = Math.max(32, Math.min(4096, Number(params.get('buffer') || 256)));
    const mtu = Math.max(512, Math.min(1500, Number(params.get('mtu') || 1400)));
    const badVpnPort = Math.max(1, Math.min(65535, Number(params.get('badvpn') || 7300)));
    const upMbps = Math.max(1, Math.min(1000, Number(params.get('up') || params.get('upmbps') || 30)));
    const downMbps = Math.max(1, Math.min(2000, Number(params.get('down') || params.get('downmbps') || 100)));
    const dnsUdpForward = params.get('dns') !== '0';

    if (!cleanHost || !parsedPass) {
      throw new Error('URI UDP incomplète (hôte ou mot de passe manquant).');
    }

    return {
      sourceFormat: isHys2 ? 'hysteria2' : isHys1 ? 'hysteria1' : 'udp-custom',
      label,
      app: 'npvs',
      sshhost: cleanHost,
      port: sshPort,
      sshuser: parsedUser,
      sshpass: parsedPass,
      front: cleanHost,
      distribution: cleanHost,
      backend: DEFAULT_BACKEND_HOST,
      payloadTemplate: restPath.length ? '' : '',
      protocolMode,
      udpConfig: {
        enabled: true,
        protocolMode,
        udpPort,
        portHopping,
        obfsType,
        obfsPassword,
        intervalSec,
        bufferKb,
        mtu,
        upMbps,
        downMbps,
        badVpnPort,
        dnsUdpForward,
      },
      expiresAt: Date.now() + RETENTION_DAYS * 86_400_000,
    };
  }

  if (text.startsWith('darktunnel://')) {
    const decoded = JSON.parse(Buffer.from(text.slice('darktunnel://'.length), 'base64').toString('utf8'));
    const ssh = decoded?.sshTunnelConfig?.sshConfig || {};
    const inj = decoded?.sshTunnelConfig?.injectConfig || {};
    const sshhost = normalizeSshHost(ssh.host);
    const extracted = extractHostAndBackendFromPayload(String(inj.payload || ''));
    if (!ssh.username || !ssh.password) {
      throw new Error('Fichier .dark invalide : identifiants SSH manquants.');
    }
    return {
      sourceFormat: 'dark',
      label: String(decoded.name || ssh.username),
      app: 'dark',
      sshhost,
      port: Number(ssh.port || inj.proxyPort || 80),
      sshuser: String(ssh.username),
      sshpass: String(ssh.password),
      front: String(inj.proxyHost || extracted.front || sshhost),
      distribution: String(extracted.distribution || DEFAULT_DISTRIBUTION_HOST),
      backend: String(extracted.backend || DEFAULT_BACKEND_HOST),
      payloadTemplate: String(inj.payload || DEFAULT_PAYLOAD_TEMPLATE),
    };
  }

  if (text.startsWith('NPVO1')) {
    const jsonText = text.replace(/^NPVO1\s*/, '').trim();
    const parsed = JSON.parse(jsonText);
    const cfg = Array.isArray(parsed?.configs) ? parsed.configs[0] : null;
    const sc = cfg?.sshConfig;
    if (!sc) throw new Error('Fichier .npvs invalide : sshConfig manquant.');
    const dec = (v: unknown): string => {
      const s = String(v || '');
      if (s.startsWith('npvs1:')) {
        return Buffer.from(s.slice('npvs1:'.length), 'base64').toString('utf8');
      }
      return s;
    };
    const sshhost = normalizeSshHost(dec(sc.sshHost));
    const sshuser = dec(sc.sshUsername);
    const sshpass = dec(sc.sshPassword);
    const payload = dec(sc.payload) || DEFAULT_PAYLOAD_TEMPLATE;
    if (!sshuser || !sshpass) {
      throw new Error('Fichier .npvs invalide : identifiants SSH manquants.');
    }
    const extracted = extractHostAndBackendFromPayload(payload);
    return {
      sourceFormat: 'npvs',
      label: String(cfg.name || dec(sc.remarks) || sshuser),
      app: 'npvs',
      sshhost,
      port: Number(sc.sshPort || 80),
      sshuser,
      sshpass,
      front: String(extracted.front || sshhost),
      distribution: String(extracted.distribution || DEFAULT_DISTRIBUTION_HOST),
      backend: String(extracted.backend || DEFAULT_BACKEND_HOST),
      payloadTemplate: payload,
    };
  }

  if (text.startsWith('wrg://')) {
    const rawPart = text.slice('wrg://'.length).trim();
    const decoded = JSON.parse(Buffer.from(rawPart, 'base64url').toString('utf8')) as Partial<WrgRelayConfig> & { name?: string };
    if (!decoded?.endpointHost || !decoded?.privateKey || !decoded?.serverPublicKey || !decoded?.address) {
      throw new Error('URI wrg:// invalide ou incomplète.');
    }
    const relay: WrgTunnelConfig = {
      relayId: Number(decoded.relayId || 1),
      label: String(decoded.label || 'orange-wrg'),
      displayName: String(decoded.displayName || decoded.label || 'Orange WRG'),
      country: String(decoded.country || 'CM'),
      flag: String(decoded.flag || '🇨🇲'),
      privateKey: String(decoded.privateKey),
      address: String(decoded.address),
      serverPublicKey: String(decoded.serverPublicKey),
      endpointHost: String(decoded.endpointHost),
      endpointPort: Number(decoded.endpointPort || 80),
      wsPath: String(decoded.wsPath || '/wg'),
      hostHeader: String(decoded.hostHeader || decoded.endpointHost),
      dns: String(decoded.dns || '1.1.1.1'),
    };
    return {
      sourceFormat: 'wrg-uri',
      label: `Orange WRG · ${relay.flag} ${relay.displayName}`,
      app: 'npvs',
      sshhost: relay.endpointHost,
      port: relay.endpointPort,
      sshuser: String(decoded.name || 'wrg-peer'),
      sshpass: 'wrg-wireguard-ws',
      front: relay.hostHeader,
      distribution: relay.endpointHost,
      backend: relay.wsPath,
      payloadTemplate: '',
      protocolMode: 'wrg',
      wrgConfig: relay,
      expiresAt: Date.now() + RETENTION_DAYS * 86_400_000,
    };
  }

  if (text.startsWith('{') && (text.includes('"wgs"') || text.includes('"wg"') || text.includes('"WRG"'))) {
    const parsedJson = JSON.parse(text);
    const bundle = normalizeWrgBundle(parsedJson, 'import');
    const relay = bundle.wgs[0];
    return {
      sourceFormat: 'wrg-json',
      label: `Orange WRG · ${relay.flag} ${relay.displayName} (${bundle.name})`,
      app: 'npvs',
      sshhost: relay.endpointHost,
      port: relay.endpointPort,
      sshuser: bundle.name,
      sshpass: 'wrg-wireguard-ws',
      front: relay.hostHeader,
      distribution: relay.endpointHost,
      backend: relay.wsPath,
      payloadTemplate: '',
      protocolMode: 'wrg',
      wrgConfig: relay,
      expiresAt: bundle.expiresAtEpochMillis || Date.now() + RETENTION_DAYS * 86_400_000,
    };
  }

  throw new Error('Format non reconnu (.npvs, .dark, ybvpn://..., wrg://..., JSON WRG, udpcustom:// ou hysteria2:// attendu).');
}

export function buildWireGuardConf(relay: WrgRelayConfig, accountName = 'orange-wrg'): string {
  return [
    `# Orange WRG (${accountName}) — ${relay.flag} ${relay.displayName} (${relay.label})`,
    `# Transport WebSocket: ws://${relay.endpointHost}:${relay.endpointPort}${relay.wsPath} (Host: ${relay.hostHeader})`,
    `[Interface]`,
    `PrivateKey = ${relay.privateKey}`,
    `Address = ${relay.address}`,
    `DNS = ${relay.dns || '1.1.1.1'}`,
    `MTU = 1280`,
    ``,
    `[Peer]`,
    `PublicKey = ${relay.serverPublicKey}`,
    `AllowedIPs = 0.0.0.0/0, ::/0`,
    `Endpoint = ${relay.endpointHost}:${relay.endpointPort}`,
    `PersistentKeepalive = 25`,
    ``,
  ].join('\n');
}

export function buildWrgUri(relay: WrgRelayConfig, accountName = 'orange-wrg'): string {
  const payload = {
    v: 1,
    mode: 'WRG',
    name: accountName,
    ...relay,
  };
  return `wrg://${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')}`;
}

export interface SshTunnelProbeResult {
  ok: boolean;
  connectMs: number;
  authMs: number;
  banner: string;
  httpUpgradeStatus: string;
  tunnelTestOk: boolean;
  throughputMbps: number | null;
  error?: string;
}

export async function testSshPayloadTunnel(opts: {
  host: string;
  port: number;
  username: string;
  password: string;
  payloadTemplate?: string;
  targetTestHost?: string;
  targetTestPort?: number;
  boost?: Partial<SpeedBoostConfig>;
  timeoutMs?: number;
}): Promise<SshTunnelProbeResult> {
  const t0 = performance.now();
  const timeoutMs = opts.timeoutMs ?? 8000;
  const boost = { ...DEFAULT_SPEED_BOOST, ...(opts.boost || {}) };

  return new Promise<SshTunnelProbeResult>((resolve) => {
    const rawSock = net.connect({ host: opts.host, port: opts.port });
    let settled = false;
    let sshClient: Ssh2Client | null = null;
    const finish = (res: SshTunnelProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sshClient?.end();
      } catch {
        // ignore
      }
      try {
        rawSock.destroy();
      } catch {
        // ignore
      }
      resolve(res);
    };

    const timer = setTimeout(() => {
      finish({
        ok: false,
        connectMs: Math.round(performance.now() - t0),
        authMs: 0,
        banner: '',
        httpUpgradeStatus: '',
        tunnelTestOk: false,
        throughputMbps: null,
        error: 'Timeout connexion SSH-Payload',
      });
    }, timeoutMs);

    rawSock.once('error', (err) => {
      finish({
        ok: false,
        connectMs: Math.round(performance.now() - t0),
        authMs: 0,
        banner: '',
        httpUpgradeStatus: '',
        tunnelTestOk: false,
        throughputMbps: null,
        error: err.message,
      });
    });

    rawSock.once('connect', () => {
      if (boost.tcpNoDelay) rawSock.setNoDelay(true);
      rawSock.setKeepAlive(true, boost.keepAliveIntervalSec * 1000);
      const connectMs = Math.round((performance.now() - t0) * 100) / 100;

      const startSshOverSocket = (httpUpgradeStatus: string, leftover?: Buffer) => {
        const tAuth = performance.now();
        sshClient = new Ssh2Client();
        let banner = '';

        sshClient.on('banner', (msg) => {
          banner = String(msg || '').trim();
        });

        sshClient.once('error', (err) => {
          finish({
            ok: false,
            connectMs,
            authMs: Math.round((performance.now() - tAuth) * 100) / 100,
            banner,
            httpUpgradeStatus,
            tunnelTestOk: false,
            throughputMbps: null,
            error: err.message,
          });
        });

        sshClient.once('ready', () => {
          const authMs = Math.round((performance.now() - tAuth) * 100) / 100;
          if (!opts.targetTestHost || !opts.targetTestPort) {
            finish({
              ok: true,
              connectMs,
              authMs,
              banner: banner || 'SSH-2.0',
              httpUpgradeStatus,
              tunnelTestOk: true,
              throughputMbps: null,
            });
            return;
          }

          const tStream = performance.now();
          sshClient!.forwardOut('127.0.0.1', 0, opts.targetTestHost, opts.targetTestPort, (err, stream) => {
            if (err) {
              finish({
                ok: false,
                connectMs,
                authMs,
                banner,
                httpUpgradeStatus,
                tunnelTestOk: false,
                throughputMbps: null,
                error: err.message,
              });
              return;
            }
            let bytesTransferred = 0;
            const probeData = Buffer.alloc(64 * 1024, 0x41);
            stream.on('data', (chunk: Buffer) => {
              bytesTransferred += chunk.length;
              if (bytesTransferred >= probeData.length) {
                const sec = Math.max(0.001, (performance.now() - tStream) / 1000);
                const mbps = Math.round(((bytesTransferred * 8) / sec / 1_000_000) * 100) / 100;
                stream.end();
                finish({
                  ok: true,
                  connectMs,
                  authMs,
                  banner: banner || 'SSH-2.0',
                  httpUpgradeStatus,
                  tunnelTestOk: true,
                  throughputMbps: mbps,
                });
              }
            });
            stream.once('error', (sErr: Error) => {
              finish({
                ok: false,
                connectMs,
                authMs,
                banner,
                httpUpgradeStatus,
                tunnelTestOk: false,
                throughputMbps: null,
                error: sErr.message,
              });
            });
            stream.write(probeData);
          });
        });

        if (leftover && leftover.length > 0) {
          rawSock.unshift(leftover);
        }
        sshClient.connect({
          sock: rawSock,
          username: opts.username,
          password: opts.password,
          readyTimeout: Math.max(3000, timeoutMs - 500),
          keepaliveInterval: boost.keepAliveIntervalSec * 1000,
          keepaliveCountMax: boost.keepAliveMaxMissed,
        });
      };

      const rawPayload = String(opts.payloadTemplate || '').trim();
      if (!rawPayload) {
        startSshOverSocket('DIRECT_SSH');
        return;
      }

      const rendered = rawPayload
        .replace(/\[host\]/g, `${opts.host}:${opts.port}`)
        .replace(/\[ua\]/g, 'YoungBoyVPN/2.0')
        .replace(/\[crlf\]/g, '\r\n');

      let headerBuf = Buffer.alloc(0);
      const onHttpUpgradeData = (chunk: Buffer) => {
        headerBuf = Buffer.concat([headerBuf, chunk]);
        const str = headerBuf.toString('latin1');
        if (str.startsWith('SSH-')) {
          rawSock.off('data', onHttpUpgradeData);
          rawSock.pause();
          startSshOverSocket('DIRECT_SSH', headerBuf);
          return;
        }
        const sepIdx = headerBuf.indexOf('\r\n\r\n');
        if (sepIdx !== -1) {
          rawSock.off('data', onHttpUpgradeData);
          rawSock.pause();
          const headText = headerBuf.subarray(0, sepIdx).toString('utf8');
          const statusLine = headText.split('\r\n')[0] || '';
          const leftover = headerBuf.subarray(sepIdx + 4);
          if (!/^HTTP\/1\.[01]\s+(101|200)\b/i.test(statusLine)) {
            finish({
              ok: false,
              connectMs,
              authMs: 0,
              banner: '',
              httpUpgradeStatus: statusLine,
              tunnelTestOk: false,
              throughputMbps: null,
              error: `Payload refusé par le serveur : ${statusLine || 'Réponse invalide'}`,
            });
            return;
          }
          startSshOverSocket(statusLine, leftover);
        }
      };

      rawSock.on('data', onHttpUpgradeData);
      rawSock.write(rendered.endsWith('\r\n\r\n') ? rendered : `${rendered}\r\n\r\n`);
    });
  });
}

export class VpnTelemetryStore {
  private connections = new Map<string, VpnConnectionRecord>();

  upsertHeartbeat(record: Omit<VpnConnectionRecord, 'lastHeartbeatAt'>): VpnConnectionRecord {
    const existing = this.connections.get(record.sessionId);
    const now = Date.now();
    const merged: VpnConnectionRecord = {
      ...record,
      connectedAt: existing?.connectedAt || record.connectedAt || now,
      lastHeartbeatAt: now,
      disconnectedAt: record.status === 'disconnected' ? now : null,
    };
    this.connections.set(record.sessionId, merged);
    if (this.connections.size > 500) {
      const oldestKey = this.connections.keys().next().value;
      if (oldestKey) this.connections.delete(oldestKey);
    }
    return merged;
  }

  listConnections(user: YbUser): VpnConnectionRecord[] {
    const now = Date.now();
    for (const c of this.connections.values()) {
      if (c.status !== 'disconnected' && now - c.lastHeartbeatAt > 180_000) {
        c.status = 'disconnected';
        c.disconnectedAt = c.lastHeartbeatAt;
      }
    }
    const all = Array.from(this.connections.values()).sort((a, b) => b.lastHeartbeatAt - a.lastHeartbeatAt);
    return user.role === 'admin' ? all : all.filter((c) => c.userId === user.id);
  }
}

export function mountVpnRoutes(params: {
  app: Express;
  youngboy: YoungBoyManager;
  telemetry: VpnTelemetryStore;
  supervision?: SupervisionEngine;
  appRoot?: string;
  dataDir?: string;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
  requireAdmin: (req: Request, res: Response, next: () => void) => void;
  getAuthUser: (req: Request) => YbUser;
  getServersWithBenchmark: (force?: boolean) => Promise<SmartServerMetrics[]>;
  getAccountsForUser: (u: YbUser) => any[];
  emitLog: (level: string, msg: string, opId?: number | null, ownerId?: number | null) => void;
}): void {
  const {
    app,
    youngboy,
    telemetry,
    supervision,
    appRoot = process.cwd(),
    dataDir,
    requireAuth,
    requireAdmin,
    getAuthUser,
    getServersWithBenchmark,
    getAccountsForUser,
    emitLog,
  } = params;

  app.post('/api/vpn/auth/login', (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const out = youngboy.authenticateCredentials(username, password);
    if (!out.ok) {
      res.status(out.status || 401).json({ detail: out.error || 'Identifiants invalides.' });
      return;
    }
    res.json({
      token: out.token,
      user: {
        id: out.user.id,
        username: out.user.username,
        role: out.user.role,
        telegramChatId: out.user.telegramChatId || '',
      },
      quota: youngboy.getQuotaSummary({ role: out.user.role, user: out.user, chatId: out.user.telegramChatId, channel: 'web' }),
      boost: DEFAULT_SPEED_BOOST,
    });
  });

  app.get('/api/vpn/servers', requireAuth, async (req: Request, res: Response) => {
    const force = req.query.refresh === '1';
    const servers = await getServersWithBenchmark(force);
    const recommended = servers.find((s) => s.available) || null;
    res.json({
      servers,
      recommended,
      sshHostPresets: SSH_HOST_PRESETS,
      defaultSshHost: DEFAULT_SSH_HOST,
      boost: DEFAULT_SPEED_BOOST,
      checkedAt: Date.now(),
    });
  });

  app.post('/api/vpn/servers/benchmark', requireAuth, async (_req: Request, res: Response) => {
    const servers = await getServersWithBenchmark(true);
    const recommended = servers.find((s) => s.available) || null;
    res.json({ servers, recommended, checkedAt: Date.now() });
  });

  app.get('/api/vpn/profiles', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    const snap = youngboy.getSnapshot();
    const now = Date.now();
    const profiles = (snap.profiles || [])
      .filter((p) => {
        if (p.expires <= now || (u.role !== 'admin' && p.ownerId !== u.id)) return false;
        const blk = supervision?.isAccountBlocked(p.sshuser);
        return !blk?.blocked;
      })
      .map((p) => {
        const sshpass = youngboy.decryptSecret(p.sshpassEnc);
        const payload = buildTunnelPayload(
          p.front,
          p.distribution,
          p.backend,
          p.sshhost,
          p.payloadTemplate || DEFAULT_PAYLOAD_TEMPLATE
        );
        return {
          id: p.id,
          label: p.label,
          app: p.app,
          ownerId: p.ownerId,
          ownerName: p.ownerName,
          sshhost: p.sshhost,
          port: p.port,
          sshuser: p.sshuser,
          sshpass,
          front: p.front,
          distribution: p.distribution,
          backend: p.backend,
          payload,
          fallbackHosts: SSH_HOST_PRESETS,
          boost: DEFAULT_SPEED_BOOST,
          protocolMode: 'ssh_payload' as VpnProtocolMode,
          udpConfig: DEFAULT_UDP_CONFIG,
          created: p.created,
          expires: p.expires,
          sourceAccountId: p.sourceAccountId ?? null,
        };
      });
    const visibleAccounts = getAccountsForUser(u).filter((a) => {
      const uname = String(a.full_username || a.username || '').trim();
      return !supervision?.isAccountBlocked(uname).blocked;
    });

    const udpServers = (supervision?.listHysteriaConfigs(u) || []).map((h) => ({
      id: `udp-${h.id}`,
      rawId: h.id,
      label: h.name,
      app: 'npvs',
      ownerId: h.ownerId,
      ownerName: h.ownerName,
      sshhost: h.serverHost,
      port: h.sshPort || 80,
      sshuser: h.username || 'yb-udp',
      sshpass: h.password || h.authPassword,
      front: h.serverHost,
      distribution: h.serverHost,
      backend: DEFAULT_BACKEND_HOST,
      payload: '',
      fallbackHosts: Array.from(new Set([h.serverHost, ...SSH_HOST_PRESETS])),
      boost: DEFAULT_SPEED_BOOST,
      protocolMode: (h.protocolMode || 'udp_custom') as VpnProtocolMode,
      udpConfig: {
        enabled: true,
        protocolMode: (h.protocolMode || 'udp_custom') as VpnProtocolMode,
        udpPort: h.port,
        portHopping: h.portHopping || '20000-50000',
        obfsType: h.obfsType || 'salamander',
        obfsPassword: h.obfsPassword || '',
        intervalSec: h.udpIntervalSec || 15,
        bufferKb: h.udpBufferKb || 256,
        mtu: h.udpMtu || 1400,
        upMbps: h.upMbps || 30,
        downMbps: h.downMbps || 100,
        badVpnPort: h.badVpnPort || 7300,
        dnsUdpForward: h.dnsUdpForward !== false,
      },
      created: (h.createdAt || Math.floor(now / 1000)) * 1000,
      expires: h.expiresAt || now + RETENTION_DAYS * 86_400_000,
      sourceAccountId: null,
    }));

    res.json({
      profiles,
      accounts: visibleAccounts,
      udpServers,
      udpServerInfo: supervision?.getUdpServerInfo(String(req.headers['x-forwarded-host'] || req.get('host') || '')) || null,
      boost: DEFAULT_SPEED_BOOST,
    });
  });

  app.get('/api/vpn/udp-servers', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    const reqHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    const list = supervision?.listHysteriaConfigs(u) || [];
    res.json({
      ok: true,
      serverInfo: supervision?.getUdpServerInfo(reqHost) || null,
      udpServers: list,
    });
  });

  app.get('/api/vpn/wrg', requireAuth, (_req: Request, res: Response) => {
    const bundle = loadWrgBundle(appRoot, dataDir);
    if (!bundle) {
      res.status(404).json({ detail: 'Configuration Orange WRG introuvable.' });
      return;
    }
    const relays = bundle.wgs.map((relay) => ({
      ...relay,
      wrgUri: buildWrgUri(relay, bundle.name),
      wgConf: buildWireGuardConf(relay, bundle.name),
    }));
    res.json({ ok: true, bundle, relays });
  });

  app.post('/api/vpn/wrg/import', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    if (!dataDir) {
      res.status(503).json({ detail: 'Répertoire de données WRG indisponible.' });
      return;
    }
    try {
      const rawContent =
        typeof req.body?.content === 'string'
          ? req.body.content.trim()
          : typeof req.body === 'object' && req.body
            ? req.body
            : '';
      if (!rawContent) {
        res.status(400).json({ detail: 'Payload JSON WRG requis.' });
        return;
      }
      const bundle = validateAndSaveWrgBundle(dataDir, rawContent);
      emitLog('INFO', `[Orange WRG] ${u.username} a mis à jour la configuration WRG (${bundle.wgs.length} relais).`, null, u.id);
      const relays = bundle.wgs.map((relay) => ({
        ...relay,
        wrgUri: buildWrgUri(relay, bundle.name),
        wgConf: buildWireGuardConf(relay, bundle.name),
      }));
      res.json({ ok: true, bundle, relays });
    } catch (err: any) {
      res.status(400).json({ detail: err?.message || 'Configuration WRG invalide.' });
    }
  });

  app.post('/api/vpn/wrg/probe', requireAuth, async (req: Request, res: Response) => {
    const bundle = loadWrgBundle(appRoot, dataDir);
    if (!bundle) {
      res.status(404).json({ detail: 'Configuration Orange WRG introuvable.' });
      return;
    }
    const relayId = req.body?.relayId != null ? Number(req.body.relayId) : null;
    const targets = relayId ? bundle.wgs.filter((r) => r.relayId === relayId) : bundle.wgs;
    if (targets.length === 0) {
      res.status(404).json({ detail: `Relais WRG #${relayId} introuvable.` });
      return;
    }
    const results = await Promise.all(
      targets.map(async (relay) => {
        const probe = await probeServerAndTweak({
          host: relay.endpointHost,
          port: relay.endpointPort,
          protocol: 'WRG',
          wsPath: relay.wsPath,
          hostHeader: relay.hostHeader,
          timeoutMs: 5000,
        });
        return {
          relayId: relay.relayId,
          label: relay.label,
          displayName: relay.displayName,
          country: relay.country,
          flag: relay.flag,
          hostHeader: relay.hostHeader,
          wsPath: relay.wsPath,
          ...probe,
        };
      })
    );
    res.json({ ok: true, results });
  });

  app.get('/api/vpn/wrg/export/:relayId', requireAuth, (req: Request, res: Response) => {
    const bundle = loadWrgBundle(appRoot, dataDir);
    if (!bundle) {
      res.status(404).json({ detail: 'Configuration Orange WRG introuvable.' });
      return;
    }
    const relayId = Number(req.params.relayId);
    const relay = bundle.wgs.find((r) => r.relayId === relayId);
    if (!relay) {
      res.status(404).json({ detail: `Relais WRG #${relayId} introuvable.` });
      return;
    }
    const fmt = String(req.query.format || 'conf').toLowerCase();
    if (fmt === 'uri') {
      res.json({ ok: true, relayId: relay.relayId, wrgUri: buildWrgUri(relay, bundle.name) });
      return;
    }
    if (fmt === 'json') {
      res.type('application/json');
      res.setHeader('Content-Disposition', `attachment; filename="orange-wrg-${relay.label}.json"`);
      res.send(JSON.stringify({ name: bundle.name, wg: relay, modes: ['WRG'] }, null, 2));
      return;
    }
    res.type('text/plain');
    res.setHeader('Content-Disposition', `attachment; filename="orange-wrg-${relay.label}.conf"`);
    res.send(buildWireGuardConf(relay, bundle.name));
  });

  app.get('/api/vpn/profiles/:id/codes', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    const pid = Number(req.params.id);
    const p = youngboy.getSnapshot().profiles.find((x) => x.id === pid);
    if (!p || p.expires <= Date.now()) {
      res.status(404).json({ detail: 'Configuration introuvable ou expirée.' });
      return;
    }
    if (u.role !== 'admin' && p.ownerId !== u.id) {
      res.status(403).json({ detail: 'Accès interdit.' });
      return;
    }
    const fwdHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    const fwdProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const baseUrl =
      (process.env.APP_URL || '').trim().replace(/\/+$/, '') ||
      (fwdHost ? `${fwdProto}://${fwdHost}` : '');

    const onlineCode = buildOnlineImportCode({
      profileId: p.id,
      accountId: p.sourceAccountId ?? undefined,
      ownerId: p.ownerId,
      serverUrl: baseUrl,
      expiresAt: p.expires,
    });
    const offlineCode = buildOfflineImportCodeFromProfile(p, (enc) => youngboy.decryptSecret(enc));
    res.json({
      profileId: p.id,
      label: p.label,
      onlineCode,
      offlineCode,
      expiresAt: p.expires,
    });
  });

  app.get('/api/vpn/accounts/:id/codes', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    const accId = Number(req.params.id);
    const acc = getAccountsForUser(u).find((a) => Number(a.id) === accId);
    if (!acc) {
      res.status(404).json({ detail: 'Compte SSH introuvable ou accès refusé.' });
      return;
    }
    const sshhost = normalizeSshHost(String(req.query.sshhost || DEFAULT_SSH_HOST));
    const fwdHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    const fwdProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const baseUrl =
      (process.env.APP_URL || '').trim().replace(/\/+$/, '') ||
      (fwdHost ? `${fwdProto}://${fwdHost}` : '');
    const expiresAt = Number(acc.expires_at_ms || Date.now() + RETENTION_DAYS * 86_400_000);
    const linkedProfile = youngboy.getSnapshot().profiles.find((p) => p.sourceAccountId === acc.id);
    const onlineCode = buildOnlineImportCode({
      profileId: linkedProfile?.id,
      accountId: acc.id,
      ownerId: u.id,
      serverUrl: baseUrl,
      expiresAt,
    });
    const offlineCode = buildOfflineImportCodeFromAccount(acc, sshhost);
    res.json({
      accountId: acc.id,
      label: acc.full_username,
      sshhost,
      onlineCode,
      offlineCode,
      expiresAt,
    });
  });

  app.post('/api/vpn/codes/resolve', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    const rawCode = String(req.body?.code || '').trim();
    try {
      const parsed = parseImportedConfig(rawCode);
      if (parsed.sourceFormat === 'ybvpn-online' && parsed.onlineToken) {
        const tok = parsed.onlineToken;
        const p = youngboy
          .getSnapshot()
          .profiles.find((x) => (tok.profileId ? x.id === tok.profileId : x.sourceAccountId === tok.accountId));
        if (!p || p.expires <= Date.now()) {
          res.status(404).json({ detail: 'Configuration expirée ou introuvable.' });
          return;
        }
        if (u.role !== 'admin' && p.ownerId !== u.id) {
          res.status(403).json({ detail: 'Ce code online appartient à un autre compte.' });
          return;
        }
        const blockCheck = supervision?.isAccountBlocked(p.sshuser);
        if (blockCheck?.blocked) {
          res.status(403).json({ detail: `Compte SSH bloqué (${blockCheck.reason || 'quota ou administrateur'}).` });
          return;
        }
        const sshpass = youngboy.decryptSecret(p.sshpassEnc);
        const payload = buildTunnelPayload(
          p.front,
          p.distribution,
          p.backend,
          p.sshhost,
          p.payloadTemplate || DEFAULT_PAYLOAD_TEMPLATE
        );
        res.json({
          ok: true,
          sourceFormat: 'ybvpn-online',
          config: {
            id: p.id,
            label: p.label,
            app: p.app,
            sshhost: p.sshhost,
            port: p.port,
            sshuser: p.sshuser,
            sshpass,
            front: p.front,
            distribution: p.distribution,
            backend: p.backend,
            payload,
            fallbackHosts: SSH_HOST_PRESETS,
            boost: DEFAULT_SPEED_BOOST,
            expiresAt: p.expires,
          },
        });
        return;
      }

      const offlineBlock = supervision?.isAccountBlocked(parsed.sshuser);
      if (offlineBlock?.blocked) {
        res.status(403).json({ detail: `Compte SSH bloqué (${offlineBlock.reason || 'quota ou administrateur'}).` });
        return;
      }

      res.json({
        ok: true,
        sourceFormat: parsed.sourceFormat,
        config: {
          label: parsed.label,
          app: parsed.app,
          sshhost: parsed.sshhost,
          port: parsed.port,
          sshuser: parsed.sshuser,
          sshpass: parsed.sshpass,
          front: parsed.front,
          distribution: parsed.distribution,
          backend: parsed.backend,
          payload: parsed.payloadTemplate
            ? buildTunnelPayload(parsed.front, parsed.distribution, parsed.backend, parsed.sshhost, parsed.payloadTemplate)
            : '',
          fallbackHosts: Array.from(new Set([parsed.sshhost, ...SSH_HOST_PRESETS])),
          boost: DEFAULT_SPEED_BOOST,
          protocolMode: parsed.protocolMode || parsed.udpConfig?.protocolMode || 'ssh_payload',
          udpConfig: parsed.udpConfig || DEFAULT_UDP_CONFIG,
          wrgConfig: parsed.wrgConfig,
          expiresAt: parsed.expiresAt || Date.now() + RETENTION_DAYS * 86_400_000,
        },
      });
    } catch (err: any) {
      res.status(400).json({ detail: err?.message || 'Impossible de décoder cette configuration.' });
    }
  });

  app.post('/api/vpn/custom-server', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    try {
      const b = req.body || {};
      const reqHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
      const serverInfo = supervision?.getUdpServerInfo(reqHost);
      const serverHost = String(b.serverHost || b.host || b.sshhost || b.serverAddress || serverInfo?.host || '').trim();
      const username = String(b.username || b.sshuser || '').trim();
      const password = String(b.password || b.sshpass || '').trim();
      if (!serverHost || !isValidHostname(serverHost)) {
        res.status(400).json({ detail: 'Adresse serveur invalide.' });
        return;
      }
      const protocolMode = (b.protocolMode || 'udp_custom') as any;
      if (supervision) {
        const rec = supervision.generateHysteriaConfig({
          name: b.name || b.label || `UDP-${serverHost}`,
          protocolMode,
          serverHost,
          port: Number(b.udpPort || b.port || serverInfo?.udpPort || 41234),
          sshPort: Number(b.sshPort || 80),
          portHopping: String(b.portHopping || '20000-50000'),
          username: username || undefined,
          password: password || undefined,
          obfsType: b.obfsType === 'none' ? 'none' : 'salamander',
          obfsPassword: b.obfsPassword,
          upMbps: Number(b.upMbps || 30),
          downMbps: Number(b.downMbps || 100),
          udpIntervalSec: Number(b.intervalSec || b.udpIntervalSec || 15),
          udpBufferKb: Number(b.bufferKb || b.udpBufferKb || 256),
          udpMtu: Number(b.mtu || b.udpMtu || 1400),
          badVpnPort: Number(b.badVpnPort || 7300),
          dnsUdpForward: b.dnsUdpForward !== false,
          owner: { id: u.id, username: u.username, role: u.role },
        });
        emitLog('INFO', `[Custom UDP Server] ${u.username} a créé l'utilisateur UDP "${rec.username}" sur ${rec.serverHost}:${rec.port}.`, null, u.id);
        res.json({ ok: true, config: rec });
        return;
      }
      res.status(503).json({ detail: 'Service UDP non initialisé.' });
    } catch (err: any) {
      res.status(400).json({ detail: err?.message || 'Erreur configuration serveur custom.' });
    }
  });

  app.post('/api/vpn/profiles/import', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    const rawContent = String(req.body?.content || req.body?.code || '').trim();
    try {
      const parsed = parseImportedConfig(rawContent);
      if (parsed.sourceFormat === 'ybvpn-online' && parsed.onlineToken) {
        const tok = parsed.onlineToken;
        const p = youngboy
          .getSnapshot()
          .profiles.find((x) => (tok.profileId ? x.id === tok.profileId : x.sourceAccountId === tok.accountId));
        if (!p || p.expires <= Date.now()) {
          res.status(404).json({ detail: 'Configuration online introuvable ou expirée.' });
          return;
        }
        if (u.role !== 'admin' && p.ownerId !== u.id) {
          res.status(403).json({ detail: 'Accès interdit à ce code online.' });
          return;
        }
        res.json({ ok: true, imported: false, existingProfileId: p.id, label: p.label });
        return;
      }

      const gate = youngboy.checkCreationAllowed({ role: u.role, user: u, chatId: u.telegramChatId, channel: 'web' });
      if (!gate.ok) {
        res.status(429).json({ detail: gate.reason });
        return;
      }
      const created = youngboy.createProfileForUser(u, {
        label: parsed.label,
        app: parsed.app,
        sshhost: parsed.sshhost,
        port: parsed.port,
        sshuser: parsed.sshuser,
        sshpass: parsed.sshpass,
        front: parsed.front,
        distribution: parsed.distribution,
        backend: parsed.backend,
        payloadTemplate: parsed.payloadTemplate,
      });
      emitLog('INFO', `[VPN Import] ${u.username} a importé "${created.profile.label}" (${parsed.sourceFormat}).`, null, u.id);
      res.json({ ok: true, imported: true, profile: created.profile, expiresISO: created.expiresISO });
    } catch (err: any) {
      res.status(400).json({ detail: err?.message || 'Import invalide.' });
    }
  });

  app.post('/api/vpn/connect-telemetry', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    if (!u.active) {
      res.status(403).json({ detail: 'Compte désactivé par l’administrateur.' });
      return;
    }
    const b = req.body || {};
    const sshUser = String(b.sshUsername || b.sshuser || '').trim();
    if (sshUser && supervision) {
      const supRes = supervision.recordMobileTelemetry({
        sshUsername: sshUser,
        serverHost: String(b.sshHost || DEFAULT_SSH_HOST).slice(0, 64),
        serverName: String(b.serverName || DEFAULT_SSH_HOST).slice(0, 64),
        sessionId: String(b.sessionId || `${u.id}-${b.platform || 'mobile'}`).slice(0, 64),
        state: b.status === 'disconnected' ? 'disconnected' : b.status === 'reconnecting' ? 'reconnecting' : 'connected',
        rxBytes: Math.max(0, Number(b.rxBytes || 0)),
        txBytes: Math.max(0, Number(b.txBytes || 0)),
        downloadMbps: b.downloadMbps != null ? Number(b.downloadMbps) : undefined,
        uploadMbps: b.uploadMbps != null ? Number(b.uploadMbps) : undefined,
        pingMs: b.pingMs != null ? Number(b.pingMs) : undefined,
        remoteIp: String(req.ip || req.socket.remoteAddress || ''),
        platform: String(b.platform || 'mobile').slice(0, 24),
        engine: String(b.engine || b.protocolMode || '').slice(0, 32),
      });
      if (supRes.blocked) {
        res.status(403).json({ detail: `Compte SSH bloqué : ${supRes.reason || 'quota ou administrateur'}.` });
        return;
      }
    }
    const sessionId = String(b.sessionId || `${u.id}-${b.platform || 'mobile'}`).slice(0, 64);
    const rec = telemetry.upsertHeartbeat({
      sessionId,
      userId: u.id,
      username: u.username,
      role: u.role,
      platform: b.platform === 'ios' ? 'ios' : b.platform === 'desktop' ? 'desktop' : 'android',
      deviceName: String(b.deviceName || 'Appareil Mobile').slice(0, 64),
      appVersion: String(b.appVersion || '2.0.0').slice(0, 24),
      serverKey: String(b.serverKey || 'auto').slice(0, 32),
      serverName: String(b.serverName || DEFAULT_SSH_HOST).slice(0, 64),
      sshHost: String(b.sshHost || DEFAULT_SSH_HOST).slice(0, 64),
      status: b.status === 'disconnected' ? 'disconnected' : b.status === 'reconnecting' ? 'reconnecting' : 'connected',
      pingMs: b.pingMs != null ? Number(b.pingMs) : null,
      downloadMbps: b.downloadMbps != null ? Number(b.downloadMbps) : null,
      uploadMbps: b.uploadMbps != null ? Number(b.uploadMbps) : null,
      rxBytes: Math.max(0, Number(b.rxBytes || 0)),
      txBytes: Math.max(0, Number(b.txBytes || 0)),
      failoverCount: Math.max(0, Number(b.failoverCount || 0)),
      boostEnabled: b.boostEnabled !== false,
      connectedAt: Number(b.connectedAt || Date.now()),
    });
    res.json({ ok: true, connection: rec, boost: DEFAULT_SPEED_BOOST });
  });

  app.post('/api/vpn/heartbeat', (req: Request, res: Response) => {
    const rawBody = req.body;
    const rawStr =
      typeof rawBody === 'string'
        ? rawBody.trim()
        : typeof rawBody?.packet === 'string'
          ? rawBody.packet.trim()
          : typeof rawBody?.raw === 'string'
            ? rawBody.raw.trim()
            : '';

    const hasSignedJson =
      rawBody && typeof rawBody === 'object' && typeof rawBody.signature === 'string' && typeof rawBody.serverId === 'string';

    if (rawStr || hasSignedJson) {
      if (!supervision) {
        res.status(503).json({ ok: false, detail: 'Module de supervision indisponible.' });
        return;
      }
      const pkt: SignedSupervisionPacket | null = rawStr ? parseYb1Packet(rawStr) : (rawBody as SignedSupervisionPacket);
      if (!pkt) {
        res.status(400).json({ ok: false, detail: 'Paquet YB1 invalide.' });
        return;
      }
      const srcIp = String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
      const result = supervision.ingestSignedPacket(pkt, srcIp, 'http');
      if (!result.ok) {
        const isAuthErr = Boolean(
          result.error?.includes('Signature') ||
          result.error?.includes('autorisée') ||
          result.error?.includes('Compte inconnu')
        );
        const statusCode = pkt.isAppTelemetry && isAuthErr ? 401 : isAuthErr ? 403 : 400;
        res.status(statusCode).json({
          ok: false,
          detail: result.error,
        });
        return;
      }
      if (pkt.isAppTelemetry && pkt.sshUsername) {
        telemetry.upsertHeartbeat({
          sessionId: String(pkt.sessionId || `app-${pkt.sshUsername}`),
          userId: 0,
          username: String(pkt.sshUsername),
          role: 'public',
          platform: pkt.platform === 'ios' ? 'ios' : pkt.platform === 'desktop' ? 'desktop' : 'android',
          deviceName: `App ${pkt.appVersion || '2.0.0'} (${pkt.engine || 'vpn'})`,
          appVersion: String(pkt.appVersion || '2.0.0'),
          serverKey: String(pkt.serverId || 'app'),
          serverName: String(pkt.serverHost || 'App Mobile'),
          sshHost: String(pkt.serverHost || DEFAULT_SSH_HOST),
          status:
            pkt.appStatus === 'disconnected' || pkt.type === 'disconnect'
              ? 'disconnected'
              : pkt.appStatus === 'reconnecting'
                ? 'reconnecting'
                : 'connected',
          pingMs: pkt.pingMs ?? null,
          downloadMbps: pkt.downloadMbps ?? null,
          uploadMbps: pkt.uploadMbps ?? null,
          rxBytes: Math.max(0, Number(pkt.rxBytes || 0)),
          txBytes: Math.max(0, Number(pkt.txBytes || 0)),
          failoverCount: 0,
          boostEnabled: true,
          connectedAt: Date.now(),
        });
      }
      res.json({
        ok: true,
        serverTime: Date.now(),
        duplicate: Boolean(result.duplicate),
        blocked: Boolean(result.blocked),
      });
      return;
    }

    const u = youngboy.getAuthMiddleware().authenticateRequest(req);
    if (!u) {
      res.status(401).json({ detail: 'Authentification requise ou signature YB1 manquante.' });
      return;
    }
    if (!u.active) {
      res.status(403).json({ detail: 'Compte désactivé par l’administrateur.' });
      return;
    }
    const b = rawBody || {};
    const sshUser = String(b.sshUsername || b.sshuser || b.user || '').trim();
    if (sshUser && supervision) {
      const supRes = supervision.recordMobileTelemetry({
        sshUsername: sshUser,
        serverHost: String(b.sshHost || b.host || DEFAULT_SSH_HOST).slice(0, 64),
        serverName: String(b.serverName || b.sshHost || DEFAULT_SSH_HOST).slice(0, 64),
        sessionId: String(b.sessionId || `${u.id}-${b.platform || 'mobile'}`).slice(0, 64),
        state: b.status === 'disconnected' ? 'disconnected' : b.status === 'reconnecting' ? 'reconnecting' : 'connected',
        rxBytes: Math.max(0, Number(b.rxBytes || 0)),
        txBytes: Math.max(0, Number(b.txBytes || 0)),
        downloadMbps: b.downloadMbps != null ? Number(b.downloadMbps) : undefined,
        uploadMbps: b.uploadMbps != null ? Number(b.uploadMbps) : undefined,
        pingMs: b.pingMs != null ? Number(b.pingMs) : undefined,
        remoteIp: String(req.ip || req.socket.remoteAddress || ''),
        platform: String(b.platform || 'mobile').slice(0, 24),
        engine: String(b.engine || b.protocolMode || '').slice(0, 32),
      });
      if (supRes.blocked) {
        res.status(403).json({ detail: `Compte bloqué : ${supRes.reason || 'quota dépassé'}.`, blocked: true });
        return;
      }
    }
    const sessionId = String(b.sessionId || `${u.id}-${b.platform || 'mobile'}`).slice(0, 64);
    const rec = telemetry.upsertHeartbeat({
      sessionId,
      userId: u.id,
      username: u.username,
      role: u.role,
      platform: b.platform === 'ios' ? 'ios' : b.platform === 'desktop' ? 'desktop' : 'android',
      deviceName: String(b.deviceName || 'Appareil Mobile').slice(0, 64),
      appVersion: String(b.appVersion || '2.0.0').slice(0, 24),
      serverKey: String(b.serverKey || 'auto').slice(0, 32),
      serverName: String(b.serverName || DEFAULT_SSH_HOST).slice(0, 64),
      sshHost: String(b.sshHost || DEFAULT_SSH_HOST).slice(0, 64),
      status: b.status === 'disconnected' ? 'disconnected' : b.status === 'reconnecting' ? 'reconnecting' : 'connected',
      pingMs: b.pingMs != null ? Number(b.pingMs) : null,
      downloadMbps: b.downloadMbps != null ? Number(b.downloadMbps) : null,
      uploadMbps: b.uploadMbps != null ? Number(b.uploadMbps) : null,
      rxBytes: Math.max(0, Number(b.rxBytes || 0)),
      txBytes: Math.max(0, Number(b.txBytes || 0)),
      failoverCount: Math.max(0, Number(b.failoverCount || 0)),
      boostEnabled: b.boostEnabled !== false,
      connectedAt: Number(b.connectedAt || Date.now()),
    });
    res.json({ ok: true, connection: rec, boost: DEFAULT_SPEED_BOOST });
  });

  app.get('/api/vpn/connections', requireAuth, (req: Request, res: Response) => {
    const u = getAuthUser(req);
    const connections = telemetry.listConnections(u);
    res.json({ connections });
  });

  app.post('/api/vpn/admin/users/:id/toggle', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const admin = getAuthUser(req);
    const targetId = Number(req.params.id);
    const active = req.body?.active !== false;
    try {
      const updated = youngboy.updateAdjoint(
        targetId,
        { active },
        { id: admin.id, username: admin.username, telegramChatId: admin.telegramChatId }
      );
      res.json({ ok: true, user: { id: updated.id, username: updated.username, active: updated.active } });
    } catch (err: any) {
      res.status(400).json({ detail: err?.message || 'Impossible de modifier ce compte.' });
    }
  });
}
