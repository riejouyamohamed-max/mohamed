import crypto from 'node:crypto';
import dgram from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import type { UserRole, YbUser } from './youngboy_module.js';
import {
  accumulateSessionDelta,
  applyUsageDeltaToRecord,
  buildUsageProgressBar,
  ensureUsageShape,
  escapeCsvCell,
  evaluateQuotaAndAlerts,
  formatFrenchBytes,
  getHourlyAlertThresholdBytes,
  getLastNDaysSeries,
  getLastNMonthsSeries,
  getPeriodUsageSnapshot,
  getUsageTimeZone,
  purgeExpiredSessionCounters,
  type DailyUsageEntry,
  type QuotaPeriod,
  type SessionCounterState,
  type SessionUsageHistoryItem,
} from './usage_accumulator.js';

export type AccountConnectionStatus = 'CONNECTÉ' | 'DÉCONNECTÉ' | 'ÉTAT INCONNU';
export type SupervisionEventType =
  | 'connect'
  | 'disconnect'
  | 'heartbeat'
  | 'usage'
  | 'reconcile'
  | 'auto_block'
  | 'quota_exceeded'
  | 'manual_block'
  | 'manual_unblock';

export interface SupervisedServer {
  serverId: string;
  name: string;
  host: string;
  region: string;
  authorized: boolean;
  lastSeenAt: number | null;
  lastSeq: number;
  activeSessionsCount: number;
  onlineUsersCount: number;
  packetsReceived: number;
  packetsRejected: number;
  status: 'EN LIGNE' | 'DÉGRADÉ' | 'HORS LIGNE';
}

export interface ActiveSshSession {
  key: string; // `${serverId}:${sessionId}`
  sessionId: string;
  serverId: string;
  serverHost: string;
  sshUsername: string;
  remoteIp: string;
  startedAt: number;
  lastSeenAt: number;
  rxBytes: number;
  txBytes: number;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  pingMs?: number | null;
  lastSpeedAt?: number;
  source: 'udp' | 'http' | 'mobile';
  uncertain: boolean;
  seq: number;
}

export interface ConnectionEventRecord {
  id: string;
  eventId: string;
  seq: number;
  type: SupervisionEventType;
  serverId: string;
  serverHost: string;
  sshUsername: string;
  sessionId: string;
  remoteIp: string;
  rxBytes: number;
  txBytes: number;
  source: 'udp' | 'http' | 'mobile' | 'system';
  detail: string;
  ts: number;
}

export interface AccountUsageRecord {
  sshUsername: string;
  ownerId: number | null;
  ownerName: string;
  ownerRole: UserRole;
  telegramChatId: string;
  serverAddress: string;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  totalRx?: number;
  totalTx?: number;
  since?: number;
  daily?: Record<string, DailyUsageEntry>;
  monthly?: Record<string, DailyUsageEntry>;
  hourly?: Record<string, DailyUsageEntry>;
  sessions?: SessionUsageHistoryItem[];
  bandwidthLimitBytes: number; // 0 = unlimited
  quotaPeriod?: QuotaPeriod;
  lastQuotaAlertPct?: number;
  lastQuotaAlertPeriodKey?: string;
  lastHourlyAlertKey?: string;
  blocked: boolean;
  blockedReason: string;
  blockedAt: number | null;
  lastConnectedAt: number | null;
  lastDisconnectedAt: number | null;
  lastActivityAt: number | null;
  lastRemoteIp: string;
  lastServerId: string;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  pingMs?: number | null;
  lastSpeedAt?: number;
}

export interface UsageAlertPayload {
  kind: 'quota_80' | 'quota_100' | 'hourly_spike';
  sshUsername: string;
  ownerId: number | null;
  ownerName: string;
  telegramChatId: string;
  periodBytes: number;
  quotaBytes: number;
  quotaPeriod: QuotaPeriod;
  pct: number | null;
  hourlyBytes?: number;
}

export interface ResellerAccountRecord {
  userId: number;
  username: string;
  role: UserRole;
  telegramChatId: string;
  active: boolean;
  accountsManaged: number;
  updatedAt: number;
}

export type UdpProtocolMode = 'hysteria2' | 'hysteria1' | 'udp_custom' | 'ssh_udp' | 'zivpn';

export interface UdpServerSettings {
  publicHost: string;
  udpCustomPort: number;
  zivpnPort: number;
  zivpnObfs: string;
  portRange: string;
}

export interface HysteriaConfigRecord {
  id: string;
  name: string;
  version: 'v2' | 'v1';
  protocolMode?: UdpProtocolMode;
  serverHost: string;
  port: number;
  sshPort?: number;
  portHopping: string;
  username?: string;
  password?: string;
  authPassword: string;
  obfsType: 'salamander' | 'none';
  obfsPassword: string;
  sni: string;
  insecure: boolean;
  upMbps: number;
  downMbps: number;
  alpn: string;
  udpIntervalSec?: number;
  udpBufferKb?: number;
  udpMtu?: number;
  badVpnPort?: number;
  dnsUdpForward?: boolean;
  enableBinding?: boolean;
  startPort?: number;
  endPort?: number;
  senderCounter?: number;
  receiverCounter?: number;
  socksTunnelSummary?: string;
  zivpnSummary?: string;
  zivpnUri?: string;
  sourceAccountId?: number | null;
  uri: string;
  udpCustomUri?: string;
  offlineCode?: string;
  clientJson: string;
  ownerId: number | null;
  ownerName: string;
  ownerRole: UserRole;
  createdAt: number;
  expiresAt?: number;
  expiresDate?: string;
}

export interface AccountSupervisionView {
  sshUsername: string;
  ownerId: number | null;
  ownerName: string;
  ownerRole: UserRole;
  telegramChatId: string;
  serverId: string;
  serverAddress: string;
  status: AccountConnectionStatus;
  blocked: boolean;
  blockedReason: string;
  blockedAt: number | null;
  lastConnectedAt: number | null;
  lastDisconnectedAt: number | null;
  lastActivityAt: number | null;
  connectionDurationSec: number;
  remoteIp: string;
  activeSessionsCount: number;
  activeSessions: Array<{
    sessionId: string;
    serverId: string;
    serverHost: string;
    remoteIp: string;
    startedAt: number;
    lastSeenAt: number;
    rxBytes: number;
    txBytes: number;
    downloadMbps: number;
    uploadMbps: number;
    pingMs: number | null;
    uncertain: boolean;
    source: string;
  }>;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number | null;
  todayBytes?: number;
  monthBytes?: number;
  since?: number;
  quotaPeriod?: QuotaPeriod;
  bandwidthLimitBytes: number;
  usagePct: number | null;
}

export interface SupervisionSnapshot {
  schemaVersion: number;
  servers: SupervisedServer[];
  active_sessions: ActiveSshSession[];
  connection_events: ConnectionEventRecord[];
  account_usage: Record<string, AccountUsageRecord>;
  last_counters?: Record<string, Record<string, SessionCounterState>>;
  daily_report_subscribers?: string[];
  last_daily_report_day?: string;
  reseller_accounts: ResellerAccountRecord[];
  hysteria_configs: HysteriaConfigRecord[];
  seq_by_server: Record<string, number>;
  udp_settings?: UdpServerSettings;
}

export interface SignedSupervisionPacket {
  eventId?: string;
  seq?: number;
  ts?: number;
  type: 'connect' | 'disconnect' | 'heartbeat' | 'usage' | 'reconcile';
  serverId: string;
  serverHost?: string;
  sshUsername?: string;
  sessionId?: string;
  remoteIp?: string;
  platform?: string;
  engine?: string;
  rxBytes?: number;
  txBytes?: number;
  deltaRxBytes?: number;
  deltaTxBytes?: number;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  pingMs?: number | null;
  activeSessions?: Array<{
    sessionId: string;
    sshUsername: string;
    remoteIp?: string;
    startedAt?: number;
    rxBytes?: number;
    txBytes?: number;
  }>;
  appVersion?: string;
  appStatus?: 'connected' | 'reconnecting' | 'disconnected';
  isAppTelemetry?: boolean;
  signedPayload?: string;
  signature: string;
}

const STALE_UNKNOWN_SEC = Math.max(30, Number(process.env.SUPERVISION_STALE_UNKNOWN_SEC || 90) || 90);
const STALE_EXPIRE_SEC = Math.max(STALE_UNKNOWN_SEC + 30, Number(process.env.SUPERVISION_STALE_EXPIRE_SEC || 300) || 300);
const MAX_EVENTS = 1000;
const MAX_SEEN_IDS = 5000;
const REPLAY_WINDOW_MS = 120_000;

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function normalizeTsSec(rawTs?: number): number {
  const n = Number(rawTs || 0);
  if (!Number.isFinite(n) || n <= 0) return nowSec();
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

function cleanIp(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.startsWith('::ffff:') ? s.slice(7) : s;
}

function sanitizeBindHost(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '0.0.0.0';
  if (net.isIP(s) > 0 || s.toLowerCase() === 'localhost') return s;
  return '0.0.0.0';
}

function parseEnvPort(raw: string | undefined, fallback: number, disallow: number[] = []): number {
  const s = String(raw || '').trim();
  if (!/^\d+$/.test(s)) return fallback;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return fallback;
  if (disallow.includes(n)) return fallback;
  return n;
}

function isEnvEnabled(raw: string | undefined, defaultVal = true): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return defaultVal;
  if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
  return true;
}

function sanitizePublicHost(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s || /^(true|false|yes|no|on|off|1|0|null|undefined)$/i.test(s)) return '';
  if (net.isIP(s) > 0 || (/^[a-zA-Z0-9.-]+$/.test(s) && s.includes('.'))) return s;
  return '';
}

export function buildCanonicalSupervisionString(pkt: Omit<SignedSupervisionPacket, 'signature'>): string {
  const tsVal = Number(pkt.ts || 0);
  const seqVal = Number(pkt.seq || 0);
  const rxVal = Math.max(0, Math.floor(Number(pkt.rxBytes ?? pkt.deltaRxBytes ?? 0)));
  const txVal = Math.max(0, Math.floor(Number(pkt.txBytes ?? pkt.deltaTxBytes ?? 0)));
  return [
    String(pkt.eventId || ''),
    String(seqVal),
    String(tsVal),
    String(pkt.type || ''),
    String(pkt.serverId || ''),
    String(pkt.sshUsername || ''),
    String(pkt.sessionId || ''),
    String(rxVal),
    String(txVal),
  ].join('|');
}

export function signSupervisionPacket(
  pkt: Omit<SignedSupervisionPacket, 'signature'>,
  secret: string
): SignedSupervisionPacket {
  const canonical = buildCanonicalSupervisionString(pkt);
  const sig = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  return { ...pkt, signature: sig };
}

export function parseYb1Packet(rawText: string): SignedSupervisionPacket | null {
  const trimmed = String(rawText || '').trim();
  if (!trimmed.startsWith('YB1|')) return null;
  const parts = trimmed.split('|');
  if (parts.length < 3) return null;

  // Support key=value form: YB1|eventId=...|seq=...|ts=...|type=...|serverId=...|sshUsername=...|sessionId=...|rxBytes=...|txBytes=...|signature=...
  if (parts.slice(1).some((p) => p.includes('='))) {
    const kv: Record<string, string> = {};
    for (const seg of parts.slice(1)) {
      const idx = seg.indexOf('=');
      if (idx > 0) {
        kv[seg.slice(0, idx).trim()] = seg.slice(idx + 1).trim();
      }
    }
    const typeRaw = (kv.type || kv.status || 'heartbeat').toLowerCase();
    const type = (['connect', 'disconnect', 'heartbeat', 'usage', 'reconcile'].includes(typeRaw)
      ? typeRaw
      : 'heartbeat') as SignedSupervisionPacket['type'];
    return {
      eventId: kv.eventId || kv.eid || '',
      seq: Number(kv.seq || 0),
      ts: Number(kv.ts || 0),
      type,
      serverId: kv.serverId || kv.srv || '',
      serverHost: kv.serverHost || kv.host || undefined,
      sshUsername: kv.sshUsername || kv.user || kv.username || '',
      sessionId: kv.sessionId || kv.sid || '',
      remoteIp: kv.remoteIp || kv.ip || undefined,
      platform: kv.platform || undefined,
      engine: kv.engine || undefined,
      rxBytes: Number(kv.rxBytes ?? kv.rx ?? 0),
      txBytes: Number(kv.txBytes ?? kv.tx ?? 0),
      downloadMbps: kv.dl != null || kv.downloadMbps != null ? Number(kv.dl ?? kv.downloadMbps) : undefined,
      uploadMbps: kv.ul != null || kv.uploadMbps != null ? Number(kv.ul ?? kv.uploadMbps) : undefined,
      pingMs: kv.pingMs != null || kv.ping != null ? Number(kv.pingMs ?? kv.ping) : undefined,
      signature: kv.signature || kv.sig || '',
    };
  }

  // Android app 14-field format:
  // YB1|user|tsMs|seq|sessionId|status|platform|engine|rxBytes|txBytes|pingMs|host|appVersion|hmacHex
  if (parts.length === 14 && !parts.slice(1).some((p) => p.includes('='))) {
    const statusRaw = (parts[5] || '').trim().toLowerCase();
    if (statusRaw === 'connected' || statusRaw === 'reconnecting' || statusRaw === 'disconnected') {
      const user = (parts[1] || '').trim().slice(0, 64);
      const tsMs = Number(parts[2] || 0);
      const seq = Number(parts[3] || 0);
      const sessionId = (parts[4] || '').trim().slice(0, 64);
      const platform = (parts[6] || 'android').trim().slice(0, 24) || 'android';
      const engine = (parts[7] || 'ssh').trim().slice(0, 32) || 'ssh';
      const rxBytes = Math.max(0, Math.floor(Number(parts[8] || 0)));
      const txBytes = Math.max(0, Math.floor(Number(parts[9] || 0)));
      const rawPing = Number(parts[10]);
      const pingMs = Number.isFinite(rawPing) && rawPing >= 0 ? Math.round(rawPing) : null;
      const serverHost = (parts[11] || '').trim().slice(0, 128);
      const appVersion = (parts[12] || '2.0.0').trim().slice(0, 24);
      const signature = (parts[13] || '').trim().toLowerCase();
      const lastPipe = trimmed.lastIndexOf('|');
      const signedPayload = lastPipe > 0 ? trimmed.slice(0, lastPipe) : '';
      const serverId =
        engine === 'hysteria' || engine === 'zivpn' || engine === 'udp_custom'
          ? `app-${engine}`
          : 'app-ssh';
      const type: SignedSupervisionPacket['type'] = statusRaw === 'disconnected' ? 'disconnect' : 'heartbeat';
      return {
        eventId: `app-${user}-${sessionId}-${seq}`,
        seq,
        ts: tsMs,
        type,
        serverId,
        serverHost: serverHost || undefined,
        sshUsername: user,
        sessionId,
        platform,
        engine,
        rxBytes,
        txBytes,
        pingMs,
        appVersion,
        appStatus: statusRaw,
        isAppTelemetry: true,
        signedPayload,
        signature,
      };
    }
  }

  // Positional form: YB1|eventId|seq|ts|type|serverId|sshUsername|sessionId|rxBytes|txBytes|signature[|remoteIp|platform|engine|serverHost]
  if (parts.length < 11) return null;
  const typeRaw = (parts[4] || 'heartbeat').trim().toLowerCase();
  const type = (['connect', 'disconnect', 'heartbeat', 'usage', 'reconcile'].includes(typeRaw)
    ? typeRaw
    : 'heartbeat') as SignedSupervisionPacket['type'];
  return {
    eventId: (parts[1] || '').trim(),
    seq: Number(parts[2] || 0),
    ts: Number(parts[3] || 0),
    type,
    serverId: (parts[5] || '').trim(),
    sshUsername: (parts[6] || '').trim(),
    sessionId: (parts[7] || '').trim(),
    rxBytes: Number(parts[8] || 0),
    txBytes: Number(parts[9] || 0),
    signature: (parts[10] || '').trim(),
    remoteIp: parts[11]?.trim() || undefined,
    platform: parts[12]?.trim() || undefined,
    engine: parts[13]?.trim() || undefined,
    serverHost: parts[14]?.trim() || undefined,
  };
}

export function formatBytesCompact(bytes: number): string {
  return formatFrenchBytes(bytes);
}

export function formatDurationCompact(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${m}m ${remS}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h < 24) return `${h}h ${remM}m`;
  const d = Math.floor(h / 24);
  return `${d}j ${h % 24}h`;
}

export class SupervisionEngine {
  private filePath: string;
  private secretFilePath: string;
  private secret: string;
  private udpHost: string;
  private udpPort: number;
  private udpCustomPort: number;
  private allowedServerIps: Set<string>;
  private udpSocket: dgram.Socket | null = null;
  private trackingUdpSocket: dgram.Socket | null = null;
  private trackingUdpPort: number;
  private udpCustomSocket: dgram.Socket | null = null;
  private extraUdpSockets: dgram.Socket[] = [];
  private extraUdpPortsBound: number[] = [];
  private udpListening = false;
  private udpCustomListening = false;
  private udpBindError = '';
  private udpCustomSessions = new Map<string, { username: string; obfsKey: Buffer | null; lastActiveAt: number }>();
  private sweeperTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private dirty = false;
  private timeZone: string;
  private seenEventIds: string[] = [];
  private seenEventSet = new Set<string>();
  private sseClients = new Map<Response, { user: YbUser }>();
  private data: SupervisionSnapshot;
  private onSave?: (snapshot: SupervisionSnapshot) => void;
  private onBroadcast?: (eventPayload: Record<string, any>, ownerId: number | null) => void;
  private onLog?: (level: string, message: string, ownerId?: number | null) => void;
  private onUsageAlert?: (alert: UsageAlertPayload) => void;
  private resolveAccountSecrets?: (username: string) => string[];
  private resolvedVpsIpCache: { host: string; ipv4: string; resolvedAt: number } = { host: '', ipv4: '', resolvedAt: 0 };

  constructor(
    dataDir: string,
    opts?: {
      onSave?: (snapshot: SupervisionSnapshot) => void;
      onBroadcast?: (eventPayload: Record<string, any>, ownerId: number | null) => void;
      onLog?: (level: string, message: string, ownerId?: number | null) => void;
      onUsageAlert?: (alert: UsageAlertPayload) => void;
      resolveAccountSecrets?: (username: string) => string[];
      timeZone?: string;
    }
  ) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'supervision.json');
    this.secretFilePath = path.join(dataDir, '.supervision_secret');
    this.onSave = opts?.onSave;
    this.onBroadcast = opts?.onBroadcast;
    this.onLog = opts?.onLog;
    this.onUsageAlert = opts?.onUsageAlert;
    this.resolveAccountSecrets = opts?.resolveAccountSecrets;
    this.timeZone = getUsageTimeZone(opts?.timeZone);

    const trackBind = sanitizeBindHost(process.env.TRACKING_UDP_BIND);
    const supBind = sanitizeBindHost(process.env.UDP_SUPERVISION_HOST);
    this.udpHost = process.env.TRACKING_UDP_BIND && trackBind !== '0.0.0.0' ? trackBind : supBind;
    this.udpPort = parseEnvPort(process.env.UDP_SUPERVISION_PORT, 41234);
    this.trackingUdpPort = isEnvEnabled(process.env.TRACKING_UDP_ENABLED, true)
      ? parseEnvPort(process.env.TRACKING_UDP_PORT, 47999)
      : 0;
    this.udpCustomPort = parseEnvPort(process.env.UDP_CUSTOM_PORT, 41234, [22, 6000]);
    this.allowedServerIps = new Set(
      String(process.env.UDP_ALLOWED_SERVER_IPS || '')
        .split(',')
        .map((s) => cleanIp(s))
        .filter((ip) => Boolean(ip) && net.isIP(ip) > 0)
    );
    this.secret = this.loadOrCreateSecret();
    this.data = this.defaultSnapshot();
    this.loadFromDisk();
    this.recomputeServerCounters();
  }

  private defaultUdpSettings(): UdpServerSettings {
    const customPort = parseEnvPort(process.env.UDP_CUSTOM_PORT, 41234, [22, 6000]);
    const zivpnPort = parseEnvPort(process.env.ZIVPN_DEFAULT_PORT, 5667, [22, 6000]);
    const rawObfs = String(process.env.ZIVPN_OBFS || 'zivpn').trim();
    const zivpnObfs = !rawObfs || /^(1|0|true|false)$/i.test(rawObfs) ? 'zivpn' : rawObfs;
    return {
      publicHost: sanitizePublicHost(process.env.UDP_PUBLIC_HOST),
      udpCustomPort: customPort,
      zivpnPort,
      zivpnObfs,
      portRange: /^\d{1,5}-\d{1,5}$/.test(String(process.env.HYSTERIA_DEFAULT_PORT_HOPPING || '').trim())
        ? String(process.env.HYSTERIA_DEFAULT_PORT_HOPPING || '').trim()
        : '6000-19999',
    };
  }

  private defaultSnapshot(): SupervisionSnapshot {
    return {
      schemaVersion: 1,
      servers: [
        {
          serverId: 'danael-usa',
          name: 'Danael USA (Miami)',
          host: 'd76eob7wpy03j.cloudfront.net',
          region: 'US',
          authorized: true,
          lastSeenAt: null,
          lastSeq: 0,
          activeSessionsCount: 0,
          onlineUsersCount: 0,
          packetsReceived: 0,
          packetsRejected: 0,
          status: 'HORS LIGNE',
        },
        {
          serverId: 'danael-uk',
          name: 'Danael UK (London)',
          host: 'd37bawnvqx75hf.cloudfront.net',
          region: 'UK',
          authorized: true,
          lastSeenAt: null,
          lastSeq: 0,
          activeSessionsCount: 0,
          onlineUsersCount: 0,
          packetsReceived: 0,
          packetsRejected: 0,
          status: 'HORS LIGNE',
        },
        {
          serverId: 'danael-mexico',
          name: 'Danael Mexico (Monterrey)',
          host: 'd1n25gxhpkdmmt.cloudfront.net',
          region: 'MX',
          authorized: true,
          lastSeenAt: null,
          lastSeq: 0,
          activeSessionsCount: 0,
          onlineUsersCount: 0,
          packetsReceived: 0,
          packetsRejected: 0,
          status: 'HORS LIGNE',
        },
      ],
      active_sessions: [],
      connection_events: [],
      account_usage: {},
      last_counters: {},
      daily_report_subscribers: [],
      last_daily_report_day: '',
      reseller_accounts: [],
      hysteria_configs: [],
      seq_by_server: {},
      udp_settings: this.defaultUdpSettings(),
    };
  }

  private loadOrCreateSecret(): string {
    const envSecret = (process.env.UDP_SUPERVISION_SECRET || '').trim();
    if (envSecret) return envSecret;
    try {
      if (fs.existsSync(this.secretFilePath)) {
        const stored = fs.readFileSync(this.secretFilePath, 'utf8').trim();
        if (stored.length >= 16) return stored;
      }
    } catch {
      // generate fresh secret below
    }
    const generated = crypto.randomBytes(32).toString('hex');
    try {
      fs.writeFileSync(this.secretFilePath, generated, { mode: 0o600, encoding: 'utf8' });
    } catch {
      // non-fatal
    }
    return generated;
  }

  loadFromDisk(): void {
    if (fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          const def = this.defaultSnapshot();
          const rawUsage = parsed.account_usage && typeof parsed.account_usage === 'object' ? parsed.account_usage : {};
          const normalizedUsage: Record<string, AccountUsageRecord> = {};
          for (const [k, val] of Object.entries(rawUsage)) {
            if (val && typeof val === 'object') {
              normalizedUsage[k] = ensureUsageShape({ ...(val as AccountUsageRecord) });
            }
          }
          const rawUdp = parsed.udp_settings && typeof parsed.udp_settings === 'object' ? parsed.udp_settings : {};
          const defUdp = this.defaultUdpSettings();
          const rawCustomP = Number(rawUdp.udpCustomPort || 0);
          const repairedCustomPort =
            Number.isInteger(rawCustomP) && rawCustomP >= 1 && rawCustomP <= 65535 && rawCustomP !== 22 && rawCustomP !== 6000
              ? rawCustomP
              : defUdp.udpCustomPort;
          const rawZivP = Number(rawUdp.zivpnPort || 0);
          const repairedZivpnPort =
            Number.isInteger(rawZivP) && rawZivP >= 1 && rawZivP <= 65535 && rawZivP !== 22 && rawZivP !== 6000
              ? rawZivP
              : defUdp.zivpnPort;
          const rawZivObfs = String(rawUdp.zivpnObfs || '').trim();
          const repairedZivpnObfs =
            !rawZivObfs || /^(1|0|true|false)$/i.test(rawZivObfs) ? defUdp.zivpnObfs : rawZivObfs;
          const repairedUdpSettings: UdpServerSettings = {
            publicHost: sanitizePublicHost(rawUdp.publicHost) || defUdp.publicHost,
            udpCustomPort: repairedCustomPort,
            zivpnPort: repairedZivpnPort,
            zivpnObfs: repairedZivpnObfs,
            portRange: /^\d+-\d+$/.test(String(rawUdp.portRange || '').trim())
              ? String(rawUdp.portRange).trim()
              : defUdp.portRange,
          };
          this.data = {
            schemaVersion: Number(parsed.schemaVersion || 1),
            servers: Array.isArray(parsed.servers) && parsed.servers.length ? parsed.servers : def.servers,
            active_sessions: Array.isArray(parsed.active_sessions) ? parsed.active_sessions : [],
            connection_events: Array.isArray(parsed.connection_events) ? parsed.connection_events : [],
            account_usage: normalizedUsage,
            last_counters: parsed.last_counters && typeof parsed.last_counters === 'object' ? parsed.last_counters : {},
            daily_report_subscribers: Array.isArray(parsed.daily_report_subscribers) ? parsed.daily_report_subscribers : [],
            last_daily_report_day: String(parsed.last_daily_report_day || ''),
            reseller_accounts: Array.isArray(parsed.reseller_accounts) ? parsed.reseller_accounts : [],
            hysteria_configs: Array.isArray(parsed.hysteria_configs) ? parsed.hysteria_configs : [],
            seq_by_server: parsed.seq_by_server && typeof parsed.seq_by_server === 'object' ? parsed.seq_by_server : {},
            udp_settings: repairedUdpSettings,
          };
          for (const ev of this.data.connection_events) {
            if (ev.eventId && !this.seenEventSet.has(ev.eventId)) {
              this.seenEventSet.add(ev.eventId);
              this.seenEventIds.push(ev.eventId);
            }
          }
        }
      } catch {
        this.data = this.defaultSnapshot();
      }
    }
  }

  restoreBackupSnapshot(
    snap: any,
    mode: 'merge' | 'if_empty' = 'merge'
  ): { restoredUsage: number; restoredConfigs: number; restoredUdpSettings: boolean } {
    if (!snap || typeof snap !== 'object') {
      return { restoredUsage: 0, restoredConfigs: 0, restoredUdpSettings: false };
    }
    let restoredUsage = 0;
    let restoredConfigs = 0;
    let restoredUdpSettings = false;
    const nowMs = Date.now();

    if (snap.udp_settings && typeof snap.udp_settings === 'object') {
      const cur = this.getUdpSettings();
      const incomingHost = sanitizePublicHost(snap.udp_settings.publicHost);
      if (incomingHost && (!cur.publicHost || mode === 'merge')) {
        const incCustom = Number(snap.udp_settings.udpCustomPort || 0);
        const incZiv = Number(snap.udp_settings.zivpnPort || 0);
        const incObfs = String(snap.udp_settings.zivpnObfs || '').trim();
        this.data.udp_settings = {
          publicHost: incomingHost,
          udpCustomPort:
            Number.isInteger(incCustom) && incCustom >= 1 && incCustom <= 65535 && incCustom !== 22 && incCustom !== 6000
              ? incCustom
              : cur.udpCustomPort,
          zivpnPort:
            Number.isInteger(incZiv) && incZiv >= 1 && incZiv <= 65535 && incZiv !== 22 && incZiv !== 6000
              ? incZiv
              : cur.zivpnPort,
          zivpnObfs: !incObfs || /^(1|0|true|false)$/i.test(incObfs) ? cur.zivpnObfs : incObfs,
          portRange: /^\d+-\d+$/.test(String(snap.udp_settings.portRange || '').trim())
            ? String(snap.udp_settings.portRange).trim()
            : cur.portRange,
        };
        restoredUdpSettings = true;
      }
    }

    if (Array.isArray(snap.hysteria_configs)) {
      for (const h of snap.hysteria_configs) {
        if (!h || typeof h !== 'object' || !h.id) continue;
        if (h.expiresAt && Number(h.expiresAt) <= nowMs) continue;
        if (this.data.hysteria_configs.some((x) => x.id === h.id)) continue;
        this.data.hysteria_configs.push(h as HysteriaConfigRecord);
        restoredConfigs += 1;
      }
      this.data.hysteria_configs = this.data.hysteria_configs.slice(0, 200);
    }

    if (snap.account_usage && typeof snap.account_usage === 'object') {
      for (const [k, raw] of Object.entries(snap.account_usage)) {
        if (!raw || typeof raw !== 'object') continue;
        const existing = this.data.account_usage[k];
        if (!existing || (existing.totalBytes === 0 && Number((raw as any).totalBytes || 0) > 0)) {
          this.data.account_usage[k] = ensureUsageShape({ ...(raw as AccountUsageRecord) });
          restoredUsage += 1;
        }
      }
    }

    if (restoredUsage > 0 || restoredConfigs > 0 || restoredUdpSettings) {
      this.save(false);
    }
    return { restoredUsage, restoredConfigs, restoredUdpSettings };
  }

  getUdpSettings(): UdpServerSettings {
    if (!this.data.udp_settings) this.data.udp_settings = this.defaultUdpSettings();
    return { ...this.data.udp_settings };
  }

  updateUdpSettings(patch: Partial<UdpServerSettings>): UdpServerSettings {
    const cur = this.getUdpSettings();
    if (patch.publicHost !== undefined) {
      const trimmed = String(patch.publicHost || '').trim();
      if (trimmed === '') {
        cur.publicHost = '';
      } else {
        const clean = sanitizePublicHost(trimmed);
        if (!clean) {
          throw new Error('Adresse IP ou domaine VPS invalide (ex: 198.51.100.10 ou vps.mondomaine.com).');
        }
        cur.publicHost = clean;
      }
    }
    if (patch.udpCustomPort !== undefined) {
      const p = Number(patch.udpCustomPort);
      if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('Port UDP Custom invalide (1-65535).');
      cur.udpCustomPort = p;
    }
    if (patch.zivpnPort !== undefined) {
      const p = Number(patch.zivpnPort);
      if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('Port ZIVPN invalide (1-65535).');
      cur.zivpnPort = p;
    }
    if (patch.zivpnObfs !== undefined) {
      cur.zivpnObfs = String(patch.zivpnObfs || 'zivpn').trim().slice(0, 64) || 'zivpn';
    }
    if (patch.portRange !== undefined) {
      const pr = String(patch.portRange || '').trim();
      if (!/^\d{1,5}-\d{1,5}$/.test(pr)) throw new Error('Plage de ports invalide (ex: 6000-19999).');
      cur.portRange = pr;
    }
    this.data.udp_settings = cur;
    this.save(false);
    if (cur.publicHost) {
      void this.resolvePublicHostIpv4(cur.publicHost);
    } else {
      this.resolvedVpsIpCache = { host: '', ipv4: '', resolvedAt: 0 };
    }
    return { ...cur };
  }

  async resolvePublicHostIpv4(rawHost: string): Promise<string> {
    const clean = sanitizePublicHost(rawHost);
    if (!clean) return '';
    if (net.isIPv4(clean)) {
      this.resolvedVpsIpCache = { host: clean, ipv4: clean, resolvedAt: Date.now() };
      return clean;
    }
    if (/\.run\.app$|^localhost$|^127\.0\.0\.1$|^0\.0\.0\.0$/i.test(clean)) {
      return '';
    }
    try {
      const res = await dns.promises.lookup(clean, { family: 4 });
      const ip = res?.address && net.isIPv4(res.address) ? res.address : '';
      this.resolvedVpsIpCache = { host: clean, ipv4: ip, resolvedAt: Date.now() };
      return ip;
    } catch {
      this.resolvedVpsIpCache = { host: clean, ipv4: '', resolvedAt: Date.now() };
      return '';
    }
  }

  private save(emitUpdate = false): void {
    this.recomputeServerCounters();
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
    this.dirty = false;
    try {
      this.onSave?.(this.getSnapshot());
    } catch {
      // ignore persistence callback errors
    }
    if (emitUpdate) {
      this.pushRealtimeUpdate();
    }
  }

  getSnapshot(): SupervisionSnapshot {
    return JSON.parse(JSON.stringify(this.data));
  }

  getSecret(): string {
    return this.secret;
  }

  reloadSecretFromDisk(): void {
    const envSecret = (process.env.UDP_SUPERVISION_SECRET || '').trim();
    if (envSecret) {
      this.secret = envSecret;
      return;
    }
    try {
      if (fs.existsSync(this.secretFilePath)) {
        const stored = fs.readFileSync(this.secretFilePath, 'utf8').trim();
        if (stored.length >= 16) this.secret = stored;
      }
    } catch {
      // keep existing secret
    }
  }

  getUdpCustomPort(): number {
    return this.udpCustomListening ? this.udpCustomPort : this.udpPort;
  }

  getUdpServerInfo(reqHostHeader?: string): {
    host: string;
    resolvedIpv4: string;
    isCloudRunProxy: boolean;
    udpPort: number;
    localUdpPort: number;
    supervisionPort: number;
    zivpnPort: number;
    zivpnObfs: string;
    udpListening: boolean;
    portHopping: string;
    defaultStartPort: number;
    defaultEndPort: number;
    defaultSenderCounter: number;
    defaultReceiverCounter: number;
    extraPortsBound: number[];
    vpsConfigured: boolean;
    vpsSettings: UdpServerSettings;
  } {
    const vpsSettings = this.getUdpSettings();
    const explicitHost = vpsSettings.publicHost || sanitizePublicHost(process.env.UDP_PUBLIC_HOST);
    let appHost = explicitHost;
    if (!appHost) {
      const appUrl = (process.env.APP_URL || '').trim();
      if (appUrl) {
        try {
          appHost = new URL(appUrl).hostname;
        } catch {
          appHost = appUrl.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
        }
      }
    }
    if (!appHost && reqHostHeader) {
      appHost = String(reqHostHeader).split(',')[0].trim().split(':')[0];
    }
    if (!appHost) appHost = 'localhost';
    const isCloudRunProxy = /\.run\.app$|^localhost$|^127\.0\.0\.1$|^0\.0\.0\.0$/i.test(appHost);
    let resolvedIpv4 = '';
    if (explicitHost && !isCloudRunProxy) {
      if (net.isIPv4(explicitHost)) {
        resolvedIpv4 = explicitHost;
      } else if (this.resolvedVpsIpCache.host === explicitHost && Date.now() - this.resolvedVpsIpCache.resolvedAt < 300_000) {
        resolvedIpv4 = this.resolvedVpsIpCache.ipv4;
      } else {
        void this.resolvePublicHostIpv4(explicitHost);
        if (this.resolvedVpsIpCache.host === explicitHost) {
          resolvedIpv4 = this.resolvedVpsIpCache.ipv4;
        }
      }
    }
    const rangeParts = vpsSettings.portRange.split('-').map(Number);
    const defaultStartPort = Number.isInteger(rangeParts[0]) && rangeParts[0] >= 1 ? rangeParts[0] : 6000;
    const defaultEndPort = Number.isInteger(rangeParts[1]) && rangeParts[1] >= defaultStartPort ? rangeParts[1] : 19999;

    return {
      host: appHost,
      resolvedIpv4,
      isCloudRunProxy,
      udpPort: vpsSettings.publicHost ? vpsSettings.udpCustomPort : this.getUdpCustomPort(),
      localUdpPort: this.getUdpCustomPort(),
      supervisionPort: this.udpPort,
      zivpnPort: vpsSettings.zivpnPort || 5667,
      zivpnObfs: vpsSettings.zivpnObfs || 'zivpn',
      udpListening: this.udpCustomListening || this.udpListening,
      portHopping: vpsSettings.portRange || String(process.env.HYSTERIA_DEFAULT_PORT_HOPPING || '6000-19999'),
      defaultStartPort,
      defaultEndPort,
      defaultSenderCounter: 1,
      defaultReceiverCounter: 1,
      extraPortsBound: this.extraUdpPortsBound.slice(),
      vpsConfigured: Boolean(explicitHost),
      vpsSettings,
    };
  }

  getReceiverStatus() {
    return {
      udpEnabled: true,
      udpHost: this.udpHost,
      udpPort: this.udpPort,
      udpCustomPort: this.getUdpCustomPort(),
      udpListening: this.udpListening,
      udpCustomListening: this.udpCustomListening,
      udpBindError: this.udpBindError,
      allowedServerIps: Array.from(this.allowedServerIps),
      staleUnknownSec: STALE_UNKNOWN_SEC,
      staleExpireSec: STALE_EXPIRE_SEC,
    };
  }

  start(): Promise<void> {
    if (!this.sweeperTimer) {
      this.sweeperTimer = setInterval(() => {
        try {
          this.sweepStaleSessions();
        } catch {
          // keep sweeper resilient
        }
      }, 15_000);
      this.sweeperTimer.unref();
    }
    if (!this.saveTimer) {
      this.saveTimer = setInterval(() => {
        try {
          if (this.dirty) this.save(false);
        } catch {
          // keep periodic persistence resilient
        }
      }, 30_000);
      this.saveTimer.unref();
    }
    return this.startUdpReceiver().then(() => this.startUdpCustomServer());
  }

  private xorBuffer(buf: Buffer, key: Buffer | null): Buffer {
    if (!key || !key.length) return buf;
    const out = Buffer.allocUnsafe(buf.length);
    for (let i = 0; i < buf.length; i++) {
      out[i] = buf[i] ^ key[i % key.length];
    }
    return out;
  }

  private decodeUdpCustomPayload(raw: Buffer, remoteKey: string): { text: string; bytes: Buffer; obfsKey: Buffer | null } {
    const known = this.udpCustomSessions.get(remoteKey);
    if (known?.obfsKey) {
      const plain = this.xorBuffer(raw, known.obfsKey);
      const s = plain.toString('utf8');
      if (s.startsWith('YBUDPv1|') || s.startsWith('YBKEEP|') || s.startsWith('YBFWD|')) {
        return { text: s, bytes: plain, obfsKey: known.obfsKey };
      }
    }
    const rawStr = raw.toString('utf8');
    if (rawStr.startsWith('YBUDPv1|') || rawStr.startsWith('YBKEEP|') || rawStr.startsWith('YBFWD|')) {
      return { text: rawStr, bytes: raw, obfsKey: null };
    }
    for (const h of this.data.hysteria_configs) {
      if (h.obfsType === 'salamander' && h.obfsPassword) {
        const key = crypto.createHash('sha256').update(h.obfsPassword, 'utf8').digest();
        const plain = this.xorBuffer(raw, key);
        const s = plain.toString('utf8');
        if (s.startsWith('YBUDPv1|') || s.startsWith('YBKEEP|') || s.startsWith('YBFWD|')) {
          return { text: s, bytes: plain, obfsKey: key };
        }
      }
    }
    return { text: rawStr, bytes: raw, obfsKey: known?.obfsKey || null };
  }

  private findUdpAccount(username: string, password: string): HysteriaConfigRecord | undefined {
    const nowMs = Date.now();
    return this.data.hysteria_configs.find((h) => {
      if (h.expiresAt && h.expiresAt <= nowMs) return false;
      const u = (h.username || '').trim();
      const p = (h.password || h.authPassword || '').trim();
      return u === username && p === password;
    });
  }

  private handleUdpCustomDatagram(msg: Buffer, rinfo: dgram.RemoteInfo, sock: dgram.Socket): void {
    const srcIp = cleanIp(rinfo.address);
    const remoteKey = `${srcIp}:${rinfo.port}`;
    const decoded = this.decodeUdpCustomPayload(msg, remoteKey);
    const text = decoded.text;

    if (text.startsWith('YBUDPv1|')) {
      const [, rawUser = '', rawPass = '', rawMtu = '1400'] = text.split('|');
      const uname = rawUser.trim();
      const pass = rawPass.trim();
      const acc = this.findUdpAccount(uname, pass);
      const blocked = acc ? this.isAccountBlocked(uname) : { blocked: false, reason: '' };
      if (!acc || blocked.blocked) {
        const errPkt = this.xorBuffer(Buffer.from('YBUDPv1|ERR|AUTH_FAILED', 'utf8'), decoded.obfsKey);
        sock.send(errPkt, rinfo.port, rinfo.address);
        this.onLog?.('WARNING', `[UDP Custom] Auth refusée pour "${uname || '?'}" depuis ${remoteKey}.`);
        return;
      }
      const sessKey =
        acc.obfsType === 'salamander' && acc.obfsPassword
          ? crypto.createHash('sha256').update(acc.obfsPassword, 'utf8').digest()
          : decoded.obfsKey;
      this.udpCustomSessions.set(remoteKey, {
        username: uname,
        obfsKey: sessKey,
        lastActiveAt: Date.now(),
      });
      this.recordMobileTelemetry({
        sshUsername: uname,
        serverHost: acc.serverHost,
        serverName: 'UDP Custom Server',
        sessionId: `udp-${remoteKey}`,
        state: 'connected',
        rxBytes: msg.length,
        txBytes: 32,
        remoteIp: srcIp,
      });
      const okPkt = this.xorBuffer(Buffer.from(`YBUDPv1|OK|${uname}|${rawMtu}`, 'utf8'), sessKey);
      sock.send(okPkt, rinfo.port, rinfo.address);
      this.onLog?.('INFO', `[UDP Custom] Session authentifiée pour "${uname}" (${remoteKey}).`, acc.ownerId);
      return;
    }

    if (text.startsWith('YBKEEP|')) {
      const [, tsPart = String(Date.now()), rawUser = ''] = text.split('|');
      const sess = this.udpCustomSessions.get(remoteKey);
      const uname = (rawUser || sess?.username || '').trim();
      if (sess) sess.lastActiveAt = Date.now();
      if (uname) {
        this.recordMobileTelemetry({
          sshUsername: uname,
          serverHost: this.getUdpServerInfo().host,
          serverName: 'UDP Custom Server',
          sessionId: `udp-${remoteKey}`,
          state: 'connected',
          rxBytes: msg.length,
          txBytes: 24,
          remoteIp: srcIp,
        });
      }
      const ack = this.xorBuffer(Buffer.from(`YBKEEP|ACK|${tsPart}`, 'utf8'), sess?.obfsKey || decoded.obfsKey);
      sock.send(ack, rinfo.port, rinfo.address);
      return;
    }

    if (text.startsWith('YBFWD|')) {
      const p1 = decoded.bytes.indexOf(0x7c, 6);
      const p2 = p1 > 0 ? decoded.bytes.indexOf(0x7c, p1 + 1) : -1;
      if (p1 > 0 && p2 > p1) {
        const dstHost = decoded.bytes.subarray(6, p1).toString('utf8').trim() || '1.1.1.1';
        const dstPort = Number(decoded.bytes.subarray(p1 + 1, p2).toString('utf8').trim() || 53);
        const dnsPayload = decoded.bytes.subarray(p2 + 1);
        const sess = this.udpCustomSessions.get(remoteKey);
        if (!sess && this.data.hysteria_configs.length === 0) return;
        if (dstPort === 53 && dnsPayload.length >= 12 && dnsPayload.length <= 2048) {
          const targetDns = dstHost === '8.8.8.8' || dstHost === '1.1.1.1' ? dstHost : '1.1.1.1';
          const dnsSock = dgram.createSocket('udp4');
          const timer = setTimeout(() => {
            try { dnsSock.close(); } catch { /* ignore */ }
          }, 2200);
          dnsSock.once('message', (dnsResp) => {
            clearTimeout(timer);
            try { dnsSock.close(); } catch { /* ignore */ }
            const replyBuf = this.xorBuffer(dnsResp, sess?.obfsKey || decoded.obfsKey);
            sock.send(replyBuf, rinfo.port, rinfo.address);
            if (sess) {
              sess.lastActiveAt = Date.now();
              this.recordMobileTelemetry({
                sshUsername: sess.username,
                serverHost: this.getUdpServerInfo().host,
                serverName: 'UDP Custom Server',
                sessionId: `udp-${remoteKey}`,
                state: 'connected',
                rxBytes: msg.length,
                txBytes: replyBuf.length,
                remoteIp: srcIp,
              });
            }
          });
          dnsSock.on('error', () => {
            clearTimeout(timer);
            try { dnsSock.close(); } catch { /* ignore */ }
          });
          dnsSock.send(dnsPayload, 53, targetDns);
        }
      }
      return;
    }

    // SocksTunnel / generic UDP Custom auth & keepalive support (AUTH|u|p, JSON {username,password}, user:pass, or embedded credential frame)
    let authUser = '';
    let authPass = '';
    let isJsonAuth = false;
    const trimmed = text.trim();
    if (trimmed.startsWith('AUTH|')) {
      const [, u = '', p = ''] = trimmed.split('|');
      authUser = u.trim();
      authPass = p.trim();
    } else if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && (parsed.username || parsed.user) && (parsed.password || parsed.pass)) {
          authUser = String(parsed.username || parsed.user || '').trim();
          authPass = String(parsed.password || parsed.pass || '').trim();
          isJsonAuth = true;
        }
      } catch {
        // not JSON
      }
    } else if (/^[a-zA-Z0-9_.-]{3,40}:[^\s:|]{3,64}$/.test(trimmed)) {
      const sep = trimmed.indexOf(':');
      authUser = trimmed.slice(0, sep).trim();
      authPass = trimmed.slice(sep + 1).trim();
    }

    if (authUser && authPass) {
      const acc = this.findUdpAccount(authUser, authPass);
      const blocked = acc ? this.isAccountBlocked(authUser) : { blocked: false, reason: '' };
      if (!acc || blocked.blocked) {
        const errBuf = Buffer.from(isJsonAuth ? JSON.stringify({ ok: false, error: 'AUTH_FAILED' }) : 'AUTH|ERR|AUTH_FAILED', 'utf8');
        sock.send(errBuf, rinfo.port, rinfo.address);
        this.onLog?.('WARNING', `[UDP Custom / SocksTunnel] Auth refusée pour "${authUser}" depuis ${remoteKey}.`);
        return;
      }
      this.udpCustomSessions.set(remoteKey, {
        username: authUser,
        obfsKey: null,
        lastActiveAt: Date.now(),
      });
      this.recordMobileTelemetry({
        sshUsername: authUser,
        serverHost: acc.serverHost,
        serverName: 'UDP Custom Server',
        sessionId: `udp-${remoteKey}`,
        state: 'connected',
        rxBytes: msg.length,
        txBytes: 32,
        remoteIp: srcIp,
        platform: 'sockstunnel',
        engine: 'udp_custom',
      });
      const okBuf = Buffer.from(
        isJsonAuth ? JSON.stringify({ ok: true, username: authUser, startPort: acc.startPort || 6000, endPort: acc.endPort || 19999 }) : `AUTH|OK|${authUser}`,
        'utf8'
      );
      sock.send(okBuf, rinfo.port, rinfo.address);
      this.onLog?.('INFO', `[UDP Custom / SocksTunnel] Session active pour "${authUser}" (${remoteKey}).`, acc.ownerId);
      return;
    }

    // Match binary SocksTunnel handshake frames containing exact username & password of an active UDP Custom profile
    const nowMs = Date.now();
    const matchedEmbedded = this.data.hysteria_configs.find((h) => {
      if (h.expiresAt && h.expiresAt <= nowMs) return false;
      const u = (h.username || '').trim();
      const p = (h.password || h.authPassword || '').trim();
      if (u.length < 4 || p.length < 4) return false;
      return msg.includes(Buffer.from(u, 'utf8')) && msg.includes(Buffer.from(p, 'utf8'));
    });
    if (matchedEmbedded) {
      const uname = (matchedEmbedded.username || '').trim();
      const blocked = this.isAccountBlocked(uname);
      if (blocked.blocked) {
        this.onLog?.('WARNING', `[UDP Custom / SocksTunnel] Paquet bloqué pour "${uname}" (${remoteKey}).`);
        return;
      }
      this.udpCustomSessions.set(remoteKey, {
        username: uname,
        obfsKey: null,
        lastActiveAt: Date.now(),
      });
      this.recordMobileTelemetry({
        sshUsername: uname,
        serverHost: matchedEmbedded.serverHost,
        serverName: 'UDP Custom Server',
        sessionId: `udp-${remoteKey}`,
        state: 'connected',
        rxBytes: msg.length,
        txBytes: 16,
        remoteIp: srcIp,
        platform: 'sockstunnel',
        engine: 'udp_custom',
      });
      sock.send(Buffer.from('OK', 'utf8'), rinfo.port, rinfo.address);
      return;
    }

    // Ongoing UDP data packets for an already authenticated remote peer
    const existingSess = this.udpCustomSessions.get(remoteKey);
    if (existingSess && Date.now() - existingSess.lastActiveAt < 300_000) {
      const blocked = this.isAccountBlocked(existingSess.username);
      if (blocked.blocked) {
        this.udpCustomSessions.delete(remoteKey);
        return;
      }
      existingSess.lastActiveAt = Date.now();
      this.recordMobileTelemetry({
        sshUsername: existingSess.username,
        serverHost: this.getUdpServerInfo().host,
        serverName: 'UDP Custom Server',
        sessionId: `udp-${remoteKey}`,
        state: 'connected',
        rxBytes: msg.length,
        txBytes: 0,
        remoteIp: srcIp,
        platform: 'sockstunnel',
        engine: 'udp_custom',
      });
    }
  }

  setAccountSecretResolver(fn: (username: string) => string[]): void {
    this.resolveAccountSecrets = fn;
  }

  private lookupCandidateSecretsForUser(username: string): string[] {
    const u = String(username || '').trim();
    if (!u) return [];
    const secrets = new Set<string>();
    if (this.resolveAccountSecrets) {
      try {
        for (const s of this.resolveAccountSecrets(u) || []) {
          if (s) secrets.add(s);
        }
      } catch {
        // ignore external lookup error
      }
    }
    const nowMs = Date.now();
    for (const h of this.data.hysteria_configs) {
      if (h.expiresAt && h.expiresAt <= nowMs) continue;
      const pwd = String(h.password || h.authPassword || '').trim();
      if (!pwd) continue;
      if ((h.username || '').trim() === u) {
        secrets.add(pwd);
      }
      if (pwd.includes(':') && pwd.split(':')[0].trim() === u) {
        secrets.add(pwd);
      }
      if (u.startsWith('hy-')) {
        const hyId = `hy-${crypto.createHash('sha256').update(pwd, 'utf8').digest('hex').slice(0, 10)}`;
        if (hyId === u) secrets.add(pwd);
      }
    }
    return Array.from(secrets);
  }

  private handleIncomingUdpMessage(msg: Buffer, rinfo: dgram.RemoteInfo, sock: dgram.Socket): void {
    const sourceIp = cleanIp(rinfo.address);
    try {
      const text = msg.toString('utf8').trim();
      if (!text || msg.length > 65507) return;
      if (text.startsWith('{')) {
        const pkt = JSON.parse(text) as SignedSupervisionPacket;
        const result = this.ingestSignedPacket(pkt, sourceIp, 'udp');
        if (!result.ok && !result.duplicate) {
          this.onLog?.('WARNING', `[UDP Supervision] Paquet rejeté de ${sourceIp}: ${result.error}`);
        }
        return;
      }
      if (text.startsWith('YB1|')) {
        const pkt = parseYb1Packet(text);
        if (!pkt) {
          this.onLog?.('WARNING', `[UDP Supervision] Format YB1 invalide depuis ${sourceIp}`);
          return;
        }
        const result = this.ingestSignedPacket(pkt, sourceIp, 'udp');
        if (result.ok && pkt.isAppTelemetry && !result.blocked) {
          const ack = Buffer.from(`YB1R|${pkt.seq || 0}|OK|${Date.now()}`, 'utf8');
          sock.send(ack, rinfo.port, rinfo.address);
        } else if (!result.ok && !result.duplicate && !pkt.isAppTelemetry) {
          this.onLog?.('WARNING', `[UDP Supervision] Paquet YB1 rejeté de ${sourceIp}: ${result.error}`);
        }
        return;
      }
      this.handleUdpCustomDatagram(msg, rinfo, sock);
    } catch (err: any) {
      this.onLog?.('WARNING', `[UDP Supervision] Paquet invalide de ${sourceIp}: ${err?.message || err}`);
    }
  }

  startUdpReceiver(): Promise<void> {
    if (this.udpSocket) return Promise.resolve();
    const bindPrimary = new Promise<void>((resolve) => {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.udpSocket = sock;

      sock.on('message', (msg, rinfo) => this.handleIncomingUdpMessage(msg, rinfo, sock));

      sock.on('error', (err: any) => {
        this.udpListening = false;
        this.udpBindError = err?.message || String(err);
        this.onLog?.('WARNING', `[UDP Supervision] Socket erreur (${this.udpBindError}) — ingestion HTTP HMAC reste active.`);
        try {
          sock.close();
        } catch {
          // ignore
        }
        this.udpSocket = null;
        resolve();
      });

      sock.bind(this.udpPort, this.udpHost, () => {
        const addr = sock.address();
        this.udpPort = typeof addr === 'object' ? addr.port : this.udpPort;
        this.udpListening = true;
        this.udpBindError = '';
        this.onLog?.('INFO', `[UDP Supervision & UDP Custom] Récepteur UDP actif sur ${this.udpHost}:${this.udpPort}.`);
        resolve();
      });
    });

    const bindTracking =
      this.trackingUdpPort > 0 && this.trackingUdpPort !== this.udpPort && this.trackingUdpPort !== this.udpCustomPort
        ? new Promise<void>((resolve) => {
            const tsock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            this.trackingUdpSocket = tsock;
            tsock.on('message', (msg, rinfo) => this.handleIncomingUdpMessage(msg, rinfo, tsock));
            tsock.on('error', () => {
              try { tsock.close(); } catch { /* ignore */ }
              this.trackingUdpSocket = null;
              resolve();
            });
            tsock.bind(this.trackingUdpPort, this.udpHost, () => {
              this.onLog?.('INFO', `[UDP Suivi App YB1] Récepteur actif sur ${this.udpHost}:${this.trackingUdpPort}.`);
              resolve();
            });
          })
        : Promise.resolve();

    return Promise.all([bindPrimary, bindTracking]).then(() => undefined);
  }

  private parseExtraUdpPorts(): number[] {
    const raw = String(process.env.UDP_CUSTOM_EXTRA_PORTS || '').trim();
    if (!raw) return [];
    const out = new Set<number>();
    for (const part of raw.split(',')) {
      const seg = part.trim();
      if (!seg) continue;
      const range = seg.match(/^(\d+)-(\d+)$/);
      if (range) {
        const a = Math.max(1, Math.min(65535, Number(range[1])));
        const b = Math.max(a, Math.min(65535, Number(range[2])));
        for (let p = a; p <= b && out.size < 32; p++) out.add(p);
      } else if (/^\d+$/.test(seg)) {
        const p = Number(seg);
        if (p >= 1 && p <= 65535 && out.size < 32) out.add(p);
      }
    }
    return Array.from(out).filter((p) => p !== this.udpPort && p !== this.udpCustomPort);
  }

  async startUdpCustomServer(): Promise<void> {
    if (this.udpCustomPort === this.udpPort || this.udpCustomSocket) {
      this.udpCustomListening = this.udpListening;
    } else {
      await new Promise<void>((resolve) => {
        const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        this.udpCustomSocket = sock;
        sock.on('message', (msg, rinfo) => {
          try {
            if (msg.length > 0 && msg.length <= 65507) {
              this.handleIncomingUdpMessage(msg, rinfo, sock);
            }
          } catch {
            // ignore malformed datagrams
          }
        });
        sock.on('error', (err: any) => {
          this.udpCustomListening = false;
          this.onLog?.('WARNING', `[UDP Custom Server] Port :${this.udpCustomPort} non lié (${err?.message || err}).`);
          try { sock.close(); } catch { /* ignore */ }
          this.udpCustomSocket = null;
          resolve();
        });
        sock.bind(this.udpCustomPort, this.udpHost, () => {
          const addr = sock.address();
          this.udpCustomPort = typeof addr === 'object' ? addr.port : this.udpCustomPort;
          this.udpCustomListening = true;
          this.onLog?.('INFO', `[UDP Custom Server] Serveur UDP autonome actif sur ${this.udpHost}:${this.udpCustomPort}.`);
          resolve();
        });
      });
    }

    const extraPorts = this.parseExtraUdpPorts();
    for (const extraPort of extraPorts) {
      await new Promise<void>((resolve) => {
        const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        sock.on('message', (msg, rinfo) => {
          try {
            if (msg.length > 0 && msg.length <= 65507) {
              this.handleUdpCustomDatagram(msg, rinfo, sock);
            }
          } catch {
            // ignore malformed datagrams
          }
        });
        sock.on('error', () => {
          try { sock.close(); } catch { /* ignore */ }
          resolve();
        });
        sock.bind(extraPort, this.udpHost, () => {
          this.extraUdpSockets.push(sock);
          this.extraUdpPortsBound.push(extraPort);
          resolve();
        });
      });
    }
    if (this.extraUdpPortsBound.length) {
      this.onLog?.('INFO', `[UDP Custom Server] Ports SocksTunnel additionnels ouverts : ${this.extraUdpPortsBound.join(', ')}.`);
    }
  }

  stop(): void {
    if (this.sweeperTimer) {
      clearInterval(this.sweeperTimer);
      this.sweeperTimer = null;
    }
    if (this.saveTimer) {
      clearInterval(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      this.save(false);
    } catch {
      // non-fatal shutdown flush
    }
    if (this.udpSocket) {
      try {
        this.udpSocket.close();
      } catch {
        // ignore
      }
      this.udpSocket = null;
    }
    if (this.trackingUdpSocket) {
      try {
        this.trackingUdpSocket.close();
      } catch {
        // ignore
      }
      this.trackingUdpSocket = null;
    }
    if (this.udpCustomSocket) {
      try {
        this.udpCustomSocket.close();
      } catch {
        // ignore
      }
      this.udpCustomSocket = null;
    }
    for (const s of this.extraUdpSockets) {
      try {
        s.close();
      } catch {
        // ignore
      }
    }
    this.extraUdpSockets = [];
    this.extraUdpPortsBound = [];
    this.udpListening = false;
    this.udpCustomListening = false;
    for (const res of this.sseClients.keys()) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    this.sseClients.clear();
  }

  syncKnownRegistry(accounts: Array<Record<string, any>>, staffUsers: YbUser[]): void {
    let changed = false;

    const resellerCounts = new Map<number, number>();
    for (const acc of accounts || []) {
      const uname = String(acc.full_username || acc.username || '').trim();
      if (!uname) continue;
      if (acc.owner_id != null) {
        const oid = Number(acc.owner_id);
        resellerCounts.set(oid, (resellerCounts.get(oid) || 0) + 1);
      }
      const existing = this.data.account_usage[uname];
      if (!existing) {
        this.data.account_usage[uname] = ensureUsageShape({
          sshUsername: uname,
          ownerId: acc.owner_id != null ? Number(acc.owner_id) : null,
          ownerName: String(acc.owner_name || '').trim(),
          ownerRole: (acc.owner_role as UserRole) || 'admin',
          telegramChatId: String(acc.telegram_chat_id || '').trim(),
          serverAddress: String(acc.server_address || '').trim(),
          rxBytes: 0,
          txBytes: 0,
          totalBytes: 0,
          bandwidthLimitBytes: 0,
          quotaPeriod: 'total',
          blocked: false,
          blockedReason: '',
          blockedAt: null,
          lastConnectedAt: null,
          lastDisconnectedAt: null,
          lastActivityAt: null,
          lastRemoteIp: '',
          lastServerId: String(acc.server_key ? `danael-${acc.server_key}` : ''),
        }, normalizeTsSec(acc.created_at) || nowSec());
        changed = true;
      } else {
        ensureUsageShape(existing);
        if (acc.owner_id != null && existing.ownerId == null) {
          existing.ownerId = Number(acc.owner_id);
          changed = true;
        }
        if (acc.owner_name && !existing.ownerName) {
          existing.ownerName = String(acc.owner_name).trim();
          changed = true;
        }
        if (acc.telegram_chat_id && !existing.telegramChatId) {
          existing.telegramChatId = String(acc.telegram_chat_id).trim();
          changed = true;
        }
        if (acc.server_address && !existing.serverAddress) {
          existing.serverAddress = String(acc.server_address).trim();
          changed = true;
        }
      }
    }

    const nextResellers: ResellerAccountRecord[] = (staffUsers || []).map((u) => ({
      userId: u.id,
      username: u.username,
      role: u.role,
      telegramChatId: u.telegramChatId || '',
      active: Boolean(u.active),
      accountsManaged: resellerCounts.get(u.id) || 0,
      updatedAt: nowSec(),
    }));

    if (JSON.stringify(nextResellers.map((r) => [r.userId, r.username, r.role, r.active, r.accountsManaged])) !==
        JSON.stringify(this.data.reseller_accounts.map((r) => [r.userId, r.username, r.role, r.active, r.accountsManaged]))) {
      this.data.reseller_accounts = nextResellers;
      changed = true;
    }

    if (changed) this.save(false);
  }

  private ensureAccountUsage(sshUsername: string, serverAddress = ''): AccountUsageRecord {
    const cleanUser = sshUsername.trim();
    if (!this.data.account_usage[cleanUser]) {
      this.data.account_usage[cleanUser] = ensureUsageShape({
        sshUsername: cleanUser,
        ownerId: null,
        ownerName: '',
        ownerRole: 'admin',
        telegramChatId: '',
        serverAddress,
        rxBytes: 0,
        txBytes: 0,
        totalBytes: 0,
        bandwidthLimitBytes: 0,
        quotaPeriod: 'total',
        blocked: false,
        blockedReason: '',
        blockedAt: null,
        lastConnectedAt: null,
        lastDisconnectedAt: null,
        lastActivityAt: null,
        lastRemoteIp: '',
        lastServerId: '',
      }, nowSec());
    } else {
      ensureUsageShape(this.data.account_usage[cleanUser]);
      if (serverAddress && !this.data.account_usage[cleanUser].serverAddress) {
        this.data.account_usage[cleanUser].serverAddress = serverAddress;
      }
    }
    return this.data.account_usage[cleanUser];
  }

  private ensureServer(serverId: string, serverHost = ''): SupervisedServer {
    const cleanId = serverId.trim();
    let srv = this.data.servers.find((s) => s.serverId === cleanId);
    if (!srv) {
      srv = {
        serverId: cleanId,
        name: cleanId,
        host: serverHost || cleanId,
        region: 'CUSTOM',
        authorized: true,
        lastSeenAt: null,
        lastSeq: 0,
        activeSessionsCount: 0,
        onlineUsersCount: 0,
        packetsReceived: 0,
        packetsRejected: 0,
        status: 'HORS LIGNE',
      };
      this.data.servers.push(srv);
    } else if (serverHost && (!srv.host || srv.host === srv.serverId)) {
      srv.host = serverHost;
    }
    return srv;
  }

  private recordEvent(ev: Omit<ConnectionEventRecord, 'id'>): void {
    const entry: ConnectionEventRecord = {
      id: `${ev.ts}-${crypto.randomBytes(4).toString('hex')}`,
      ...ev,
    };
    this.data.connection_events.unshift(entry);
    if (this.data.connection_events.length > MAX_EVENTS) {
      this.data.connection_events = this.data.connection_events.slice(0, MAX_EVENTS);
    }
  }

  private markSeenEvent(eventId: string): boolean {
    if (!eventId) return false;
    if (this.seenEventSet.has(eventId)) return true;
    this.seenEventSet.add(eventId);
    this.seenEventIds.push(eventId);
    if (this.seenEventIds.length > MAX_SEEN_IDS) {
      const oldest = this.seenEventIds.shift();
      if (oldest) this.seenEventSet.delete(oldest);
    }
    return false;
  }

  private recomputeServerCounters(): void {
    const now = nowSec();
    for (const srv of this.data.servers) {
      const srvSessions = this.data.active_sessions.filter((s) => s.serverId === srv.serverId);
      srv.activeSessionsCount = srvSessions.length;
      srv.onlineUsersCount = new Set(srvSessions.map((s) => s.sshUsername)).size;
      if (srv.lastSeenAt == null) {
        srv.status = 'HORS LIGNE';
      } else if (now - srv.lastSeenAt <= STALE_UNKNOWN_SEC) {
        srv.status = 'EN LIGNE';
      } else if (now - srv.lastSeenAt <= STALE_EXPIRE_SEC) {
        srv.status = 'DÉGRADÉ';
      } else {
        srv.status = 'HORS LIGNE';
      }
    }
  }

  private getLastCountersForUser(username: string): Record<string, SessionCounterState> {
    if (!this.data.last_counters) this.data.last_counters = {};
    if (!this.data.last_counters[username]) this.data.last_counters[username] = {};
    return this.data.last_counters[username];
  }

  private applyUsageAndAutoBlock(
    usage: AccountUsageRecord,
    addRx: number,
    addTx: number,
    serverId: string,
    remoteIp: string,
    now: number,
    meta?: {
      sessionId?: string;
      serverHost?: string;
      platform?: string;
      engine?: string;
      startedAt?: number;
      tsSec?: number;
    }
  ): boolean {
    const eventTs = meta?.tsSec || now;
    applyUsageDeltaToRecord(usage, {
      dRx: addRx,
      dTx: addTx,
      tsSec: eventTs,
      timeZone: this.timeZone,
      sessionId: meta?.sessionId,
      host: meta?.serverHost || usage.serverAddress || serverId,
      platform: meta?.platform,
      engine: meta?.engine,
      remoteIp,
      startedAt: meta?.startedAt,
    });
    usage.lastActivityAt = now;
    if (remoteIp) usage.lastRemoteIp = remoteIp;
    if (serverId) usage.lastServerId = serverId;
    this.dirty = true;

    const evalRes = evaluateQuotaAndAlerts(usage, eventTs, this.timeZone, getHourlyAlertThresholdBytes());
    if (evalRes.quotaAlertPct === 80) {
      try {
        this.onUsageAlert?.({
          kind: 'quota_80',
          sshUsername: usage.sshUsername,
          ownerId: usage.ownerId,
          ownerName: usage.ownerName,
          telegramChatId: usage.telegramChatId,
          periodBytes: evalRes.periodBytes,
          quotaBytes: usage.bandwidthLimitBytes,
          quotaPeriod: usage.quotaPeriod || 'total',
          pct: evalRes.quotaPct,
        });
      } catch {
        // non-fatal alert hook
      }
    } else if (evalRes.quotaAlertPct === 100) {
      try {
        this.onUsageAlert?.({
          kind: 'quota_100',
          sshUsername: usage.sshUsername,
          ownerId: usage.ownerId,
          ownerName: usage.ownerName,
          telegramChatId: usage.telegramChatId,
          periodBytes: evalRes.periodBytes,
          quotaBytes: usage.bandwidthLimitBytes,
          quotaPeriod: usage.quotaPeriod || 'total',
          pct: evalRes.quotaPct,
        });
      } catch {
        // non-fatal alert hook
      }
    }

    if (evalRes.hourlyAlert) {
      this.onLog?.(
        'WARNING',
        `[Usage] Pic de consommation sur 1h pour ${usage.sshUsername} : ${formatFrenchBytes(evalRes.hourlyAlert.bytes)}.`,
        usage.ownerId
      );
      try {
        this.onUsageAlert?.({
          kind: 'hourly_spike',
          sshUsername: usage.sshUsername,
          ownerId: usage.ownerId,
          ownerName: usage.ownerName,
          telegramChatId: usage.telegramChatId,
          periodBytes: evalRes.periodBytes,
          quotaBytes: usage.bandwidthLimitBytes,
          quotaPeriod: usage.quotaPeriod || 'total',
          pct: evalRes.quotaPct,
          hourlyBytes: evalRes.hourlyAlert.bytes,
        });
      } catch {
        // non-fatal
      }
    }

    if (evalRes.shouldAutoBlock && !usage.blocked) {
      usage.blocked = true;
      usage.blockedReason = `Quota dépassé (${formatFrenchBytes(evalRes.periodBytes)} / ${formatFrenchBytes(usage.bandwidthLimitBytes)})`;
      usage.blockedAt = now;
      const killed = this.data.active_sessions.filter((s) => s.sshUsername === usage.sshUsername);
      this.data.active_sessions = this.data.active_sessions.filter((s) => s.sshUsername !== usage.sshUsername);
      if (killed.length) usage.lastDisconnectedAt = now;
      this.recordEvent({
        eventId: `quota-${usage.sshUsername}-${now}`,
        seq: 0,
        type: 'quota_exceeded',
        serverId: serverId || usage.lastServerId || 'system',
        serverHost: usage.serverAddress || '',
        sshUsername: usage.sshUsername,
        sessionId: meta?.sessionId || '',
        remoteIp: remoteIp || usage.lastRemoteIp || '',
        rxBytes: usage.rxBytes,
        txBytes: usage.txBytes,
        source: 'system',
        detail: usage.blockedReason,
        ts: now,
      });
      this.onLog?.('WARNING', `[Quota] Compte ${usage.sshUsername} bloqué automatiquement (quota_exceeded) : ${usage.blockedReason}`, usage.ownerId);
      return true;
    }
    return false;
  }

  private updateLiveSpeed(
    sess: ActiveSshSession | undefined,
    usage: AccountUsageRecord,
    dRx: number,
    dTx: number,
    explicitDl?: number | null,
    explicitUl?: number | null,
    explicitPing?: number | null
  ): void {
    const nowMs = Date.now();
    const prevMs = Number(sess?.lastSpeedAt || usage.lastSpeedAt || 0);
    const dtSec = prevMs > 0 ? Math.max(1, (nowMs - prevMs) / 1000) : 5;
    let dlMbps = 0;
    let ulMbps = 0;
    if (explicitDl != null && Number.isFinite(Number(explicitDl)) && Number(explicitDl) >= 0) {
      dlMbps = Math.round(Number(explicitDl) * 100) / 100;
    } else if (dRx > 0) {
      dlMbps = Math.max(0.01, Math.round(((dRx * 8) / dtSec / 1_000_000) * 100) / 100);
    }
    if (explicitUl != null && Number.isFinite(Number(explicitUl)) && Number(explicitUl) >= 0) {
      ulMbps = Math.round(Number(explicitUl) * 100) / 100;
    } else if (dTx > 0) {
      ulMbps = Math.max(0.01, Math.round(((dTx * 8) / dtSec / 1_000_000) * 100) / 100);
    }
    const pingVal =
      explicitPing != null && Number.isFinite(Number(explicitPing)) && Number(explicitPing) >= 0
        ? Math.round(Number(explicitPing))
        : (sess?.pingMs ?? usage.pingMs ?? null);

    if (sess) {
      sess.downloadMbps = dlMbps;
      sess.uploadMbps = ulMbps;
      sess.pingMs = pingVal;
      sess.lastSpeedAt = nowMs;
    }
    usage.downloadMbps = dlMbps;
    usage.uploadMbps = ulMbps;
    usage.pingMs = pingVal;
    usage.lastSpeedAt = nowMs;
  }

  ingestSignedPacket(
    pkt: SignedSupervisionPacket,
    sourceIp = '',
    transport: 'udp' | 'http' = 'udp'
  ): { ok: boolean; duplicate?: boolean; error?: string; blocked?: boolean } {
    if (!pkt || typeof pkt !== 'object') {
      return { ok: false, error: 'Payload JSON requis.' };
    }
    const serverId = String(pkt.serverId || '').trim();
    const type = String(pkt.type || '').trim() as SignedSupervisionPacket['type'];
    const sigHex = String(pkt.signature || '').trim().toLowerCase();
    if (!serverId || !['connect', 'disconnect', 'heartbeat', 'usage', 'reconcile'].includes(type)) {
      return { ok: false, error: 'serverId ou type d’événement invalide.' };
    }
    if (!/^[a-f0-9]{64}$/.test(sigHex)) {
      const srv = this.data.servers.find((s) => s.serverId === serverId);
      if (srv) srv.packetsRejected += 1;
      return { ok: false, error: 'Signature HMAC-SHA256 absente ou malformée.' };
    }

    const cleanSrc = cleanIp(sourceIp);
    if (!pkt.isAppTelemetry && this.allowedServerIps.size > 0 && cleanSrc && !this.allowedServerIps.has(cleanSrc) && cleanSrc !== '127.0.0.1' && cleanSrc !== '::1') {
      const srv = this.data.servers.find((s) => s.serverId === serverId);
      if (srv) srv.packetsRejected += 1;
      return { ok: false, error: `IP source non autorisée (${cleanSrc}).` };
    }

    if (pkt.isAppTelemetry && pkt.signedPayload) {
      const uname = String(pkt.sshUsername || '').trim();
      const candidates = this.lookupCandidateSecretsForUser(uname);
      if (!candidates.length) {
        const srv = this.data.servers.find((s) => s.serverId === serverId);
        if (srv) srv.packetsRejected += 1;
        return { ok: false, error: 'Compte inconnu ou expiré (signature non vérifiable).' };
      }
      const a = Buffer.from(sigHex, 'hex');
      const verified = candidates.some((secretKey) => {
        const expectedHex = crypto.createHmac('sha256', secretKey).update(pkt.signedPayload!).digest('hex');
        const b = Buffer.from(expectedHex, 'hex');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      });
      if (!verified) {
        const srv = this.data.servers.find((s) => s.serverId === serverId);
        if (srv) srv.packetsRejected += 1;
        return { ok: false, error: 'Signature HMAC-SHA256 du compte invalide.' };
      }
    } else {
      const canonical = buildCanonicalSupervisionString(pkt);
      const expectedHex = crypto.createHmac('sha256', this.secret).update(canonical).digest('hex');
      const a = Buffer.from(sigHex, 'hex');
      const b = Buffer.from(expectedHex, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        const srv = this.data.servers.find((s) => s.serverId === serverId);
        if (srv) srv.packetsRejected += 1;
        return { ok: false, error: 'Signature HMAC-SHA256 invalide.' };
      }
    }

    // Anti-replay timestamp validation (±10 min for Android app telemetry, ±120s for VPS agent)
    const rawTsNum = Number(pkt.ts || 0);
    if (!Number.isFinite(rawTsNum) || rawTsNum <= 0) {
      return { ok: false, error: 'Horodatage manquant ou invalide.' };
    }
    const tsMs = rawTsNum > 1e12 ? rawTsNum : rawTsNum * 1000;
    const allowedWindowMs = pkt.isAppTelemetry ? 600_000 : REPLAY_WINDOW_MS;
    if (Math.abs(Date.now() - tsMs) > allowedWindowMs) {
      const srv = this.data.servers.find((s) => s.serverId === serverId);
      if (srv) srv.packetsRejected += 1;
      return { ok: false, error: 'Horodatage hors fenêtre anti-replay.' };
    }

    const eventId = String(pkt.eventId || '').trim();
    if (!eventId) {
      return { ok: false, error: 'eventId requis pour déduplication.' };
    }
    if (this.markSeenEvent(eventId)) {
      return { ok: true, duplicate: true };
    }

    const now = nowSec();
    const eventTs = normalizeTsSec(rawTsNum);
    const seq = Math.max(0, Math.floor(Number(pkt.seq || 0)));
    const srv = this.ensureServer(serverId, String(pkt.serverHost || cleanSrc || ''));
    if (!srv.authorized) {
      srv.packetsRejected += 1;
      return { ok: false, error: `Serveur ${serverId} désactivé par l'administrateur.` };
    }

    const seqScopeKey = pkt.sshUsername && pkt.sessionId
      ? `${serverId}:${String(pkt.sshUsername).trim()}:${String(pkt.sessionId).trim()}`
      : serverId;
    const lastSeq = Number(this.data.seq_by_server[seqScopeKey] || 0);
    const minAcceptedSeq = pkt.isAppTelemetry ? Math.max(1, lastSeq - 3) : lastSeq + 1;
    if (seq > 0 && seq < minAcceptedSeq && type !== 'reconcile') {
      srv.packetsReceived += 1;
      srv.lastSeenAt = now;
      this.dirty = true;
      return { ok: true, duplicate: true };
    }

    srv.lastSeenAt = now;
    srv.packetsReceived += 1;
    let blockedNow = false;

    if (type === 'reconcile') {
      if (seq > lastSeq) {
        this.data.seq_by_server[seqScopeKey] = seq;
        srv.lastSeq = seq;
      }
      const incomingList = Array.isArray(pkt.activeSessions) ? pkt.activeSessions : [];
      const incomingKeys = new Set<string>();
      for (const item of incomingList) {
        const uname = String(item.sshUsername || '').trim();
        const sid = String(item.sessionId || '').trim() || `sess_${uname}`;
        if (!uname) continue;
        const usage = this.ensureAccountUsage(uname, srv.host);
        if (usage.blocked) {
          blockedNow = true;
          continue;
        }
        const key = `${serverId}:${sid}`;
        incomingKeys.add(key);
        const existing = this.data.active_sessions.find((s) => s.key === key);
        const rxVal = Math.max(0, Math.floor(Number(item.rxBytes || 0)));
        const txVal = Math.max(0, Math.floor(Number(item.txBytes || 0)));
        const userCounters = this.getLastCountersForUser(uname);
        const deltaRes = accumulateSessionDelta(userCounters[sid], { rx: rxVal, tx: txVal, seq, tsSec: eventTs });
        if (!deltaRes.accepted) {
          if (deltaRes.ignoredReason === 'outlier_over_50gb') {
            this.onLog?.('WARNING', `[Usage] Valeur aberrante (>50 Go) ignorée pour ${uname} (${sid}).`, usage.ownerId);
          }
          continue;
        }
        if (deltaRes.nextCounter) userCounters[sid] = deltaRes.nextCounter;
        if (existing) {
          existing.rxBytes = rxVal;
          existing.txBytes = txVal;
          existing.lastSeenAt = now;
          existing.uncertain = false;
          if (item.remoteIp) existing.remoteIp = cleanIp(item.remoteIp);
          if (this.applyUsageAndAutoBlock(usage, deltaRes.dRx, deltaRes.dTx, serverId, existing.remoteIp, now, {
            sessionId: sid,
            serverHost: srv.host,
            startedAt: existing.startedAt,
            tsSec: eventTs,
          })) {
            blockedNow = true;
          }
        } else {
          const rIp = cleanIp(item.remoteIp);
          const startedAt = normalizeTsSec(item.startedAt) || eventTs;
          this.data.active_sessions.push({
            key,
            sessionId: sid,
            serverId,
            serverHost: srv.host,
            sshUsername: uname,
            remoteIp: rIp,
            startedAt,
            lastSeenAt: now,
            rxBytes: rxVal,
            txBytes: txVal,
            source: transport,
            uncertain: false,
            seq,
          });
          usage.lastConnectedAt = startedAt;
          if (this.applyUsageAndAutoBlock(usage, deltaRes.dRx, deltaRes.dTx, serverId, rIp, now, {
            sessionId: sid,
            serverHost: srv.host,
            startedAt,
            tsSec: eventTs,
          })) {
            blockedNow = true;
          }
        }
      }

      const stale = this.data.active_sessions.filter((s) => s.serverId === serverId && !incomingKeys.has(s.key));
      this.data.active_sessions = this.data.active_sessions.filter((s) => s.serverId !== serverId || incomingKeys.has(s.key));
      for (const s of stale) {
        const usage = this.ensureAccountUsage(s.sshUsername, srv.host);
        usage.lastDisconnectedAt = now;
      }

      this.recordEvent({
        eventId,
        seq,
        type: 'reconcile',
        serverId,
        serverHost: srv.host,
        sshUsername: '',
        sessionId: '',
        remoteIp: cleanSrc,
        rxBytes: 0,
        txBytes: 0,
        source: transport,
        detail: `Réconciliation serveur (${incomingKeys.size} session(s) active(s), ${stale.length} fermée(s))`,
        ts: eventTs,
      });

      this.save(true);
      return { ok: true, blocked: blockedNow };
    }

    const sshUsername = String(pkt.sshUsername || '').trim();
    const sessionId = String(pkt.sessionId || '').trim() || `sess_${sshUsername || 'default'}`;
    if (!sshUsername) {
      return { ok: false, error: 'sshUsername requis pour cet événement.' };
    }

    const remoteIp = cleanIp(pkt.remoteIp || cleanSrc);
    const usage = this.ensureAccountUsage(sshUsername, srv.host);
    const key = `${serverId}:${sessionId}`;
    const existing = this.data.active_sessions.find((s) => s.key === key);

    const hasDelta = pkt.deltaRxBytes != null || pkt.deltaTxBytes != null;
    const rawRx = Math.max(0, Math.floor(Number(pkt.rxBytes || 0)));
    const rawTx = Math.max(0, Math.floor(Number(pkt.txBytes || 0)));
    const userCounters = this.getLastCountersForUser(sshUsername);

    let dRx = 0;
    let dTx = 0;
    if (hasDelta) {
      dRx = Math.max(0, Math.floor(Number(pkt.deltaRxBytes || 0)));
      dTx = Math.max(0, Math.floor(Number(pkt.deltaTxBytes || 0)));
      if (dRx > 50 * 1024 * 1024 * 1024 || dTx > 50 * 1024 * 1024 * 1024) {
        this.onLog?.('WARNING', `[Usage] Delta aberrant (>50 Go) ignoré pour ${sshUsername} (${sessionId}).`, usage.ownerId);
        return { ok: true, duplicate: true };
      }
      if (seq > 0) {
        const cur = userCounters[sessionId];
        if (cur && cur.seq > 0 && seq <= cur.seq) {
          return { ok: true, duplicate: true };
        }
        userCounters[sessionId] = {
          rx: (cur?.rx || 0) + dRx,
          tx: (cur?.tx || 0) + dTx,
          seq,
          updatedAt: eventTs,
        };
      }
    } else {
      const deltaRes = accumulateSessionDelta(userCounters[sessionId], {
        rx: rawRx,
        tx: rawTx,
        seq,
        tsSec: eventTs,
      });
      if (!deltaRes.accepted) {
        if (deltaRes.ignoredReason === 'outlier_over_50gb') {
          this.onLog?.('WARNING', `[Usage] Delta aberrant (>50 Go) ignoré pour ${sshUsername} (${sessionId}).`, usage.ownerId);
        }
        return { ok: true, duplicate: true };
      }
      dRx = deltaRes.dRx;
      dTx = deltaRes.dTx;
      if (deltaRes.nextCounter) {
        userCounters[sessionId] = deltaRes.nextCounter;
      }
    }

    if (seq > lastSeq) {
      this.data.seq_by_server[seqScopeKey] = seq;
      srv.lastSeq = Math.max(srv.lastSeq || 0, seq);
    }

    const usageMeta = {
      sessionId,
      serverHost: srv.host,
      platform: pkt.platform ? String(pkt.platform) : '',
      engine: pkt.engine ? String(pkt.engine) : '',
      startedAt: existing?.startedAt || eventTs,
      tsSec: eventTs,
    };

    if (type === 'connect') {
      if (usage.blocked) {
        this.recordEvent({
          eventId,
          seq,
          type: 'connect',
          serverId,
          serverHost: srv.host,
          sshUsername,
          sessionId,
          remoteIp,
          rxBytes: 0,
          txBytes: 0,
          source: transport,
          detail: `Connexion refusée : compte bloqué (${usage.blockedReason || 'administrateur'})`,
          ts: eventTs,
        });
        this.save(true);
        return { ok: true, blocked: true };
      }

      if (existing) {
        existing.lastSeenAt = now;
        existing.uncertain = false;
        if (remoteIp) existing.remoteIp = remoteIp;
        existing.seq = seq || existing.seq;
        this.updateLiveSpeed(existing, usage, dRx, dTx, pkt.downloadMbps, pkt.uploadMbps, pkt.pingMs);
      } else {
        const createdSess: ActiveSshSession = {
          key,
          sessionId,
          serverId,
          serverHost: srv.host,
          sshUsername,
          remoteIp,
          startedAt: eventTs,
          lastSeenAt: now,
          rxBytes: rawRx,
          txBytes: rawTx,
          source: transport,
          uncertain: false,
          seq,
        };
        this.updateLiveSpeed(createdSess, usage, dRx, dTx, pkt.downloadMbps, pkt.uploadMbps, pkt.pingMs);
        this.data.active_sessions.push(createdSess);
      }
      usage.lastConnectedAt = eventTs;
      blockedNow = this.applyUsageAndAutoBlock(usage, dRx, dTx, serverId, remoteIp, now, usageMeta);
    } else if (type === 'heartbeat' || type === 'usage') {
      if (usage.blocked) {
        this.data.active_sessions = this.data.active_sessions.filter((s) => s.sshUsername !== sshUsername);
        this.save(true);
        return { ok: true, blocked: true };
      }
      if (existing) {
        existing.lastSeenAt = now;
        existing.uncertain = false;
        existing.rxBytes = hasDelta ? existing.rxBytes + dRx : rawRx;
        existing.txBytes = hasDelta ? existing.txBytes + dTx : rawTx;
        if (remoteIp) existing.remoteIp = remoteIp;
        existing.seq = seq || existing.seq;
        this.updateLiveSpeed(existing, usage, dRx, dTx, pkt.downloadMbps, pkt.uploadMbps, pkt.pingMs);
      } else {
        const createdSess: ActiveSshSession = {
          key,
          sessionId,
          serverId,
          serverHost: srv.host,
          sshUsername,
          remoteIp,
          startedAt: eventTs,
          lastSeenAt: now,
          rxBytes: hasDelta ? dRx : rawRx,
          txBytes: hasDelta ? dTx : rawTx,
          source: transport,
          uncertain: false,
          seq,
        };
        this.updateLiveSpeed(createdSess, usage, dRx, dTx, pkt.downloadMbps, pkt.uploadMbps, pkt.pingMs);
        this.data.active_sessions.push(createdSess);
        usage.lastConnectedAt = usage.lastConnectedAt || eventTs;
      }
      blockedNow = this.applyUsageAndAutoBlock(usage, dRx, dTx, serverId, remoteIp, now, usageMeta);
    } else if (type === 'disconnect') {
      this.data.active_sessions = this.data.active_sessions.filter((s) => s.key !== key);
      usage.lastDisconnectedAt = eventTs;
      usage.downloadMbps = 0;
      usage.uploadMbps = 0;
      blockedNow = this.applyUsageAndAutoBlock(usage, dRx, dTx, serverId, remoteIp, now, usageMeta);
    }

    this.recordEvent({
      eventId,
      seq,
      type,
      serverId,
      serverHost: srv.host,
      sshUsername,
      sessionId,
      remoteIp,
      rxBytes: dRx,
      txBytes: dTx,
      source: transport,
      detail:
        type === 'connect'
          ? `Session ouverte sur ${srv.name}`
          : type === 'disconnect'
            ? `Session fermée sur ${srv.name}`
            : `Télémétrie ${type} (+${formatBytesCompact(dRx + dTx)})`,
      ts: eventTs,
    });

    this.save(true);
    return { ok: true, blocked: blockedNow };
  }

  recordMobileTelemetry(params: {
    sshUsername: string;
    serverHost: string;
    serverName?: string;
    sessionId: string;
    state: 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';
    rxBytes?: number;
    txBytes?: number;
    downloadMbps?: number | null;
    uploadMbps?: number | null;
    pingMs?: number | null;
    remoteIp?: string;
    platform?: string;
    engine?: string;
  }): { blocked: boolean; reason?: string } {
    const uname = String(params.sshUsername || '').trim();
    if (!uname) return { blocked: false };
    const usage = this.ensureAccountUsage(uname, params.serverHost);
    if (usage.blocked) {
      return { blocked: true, reason: usage.blockedReason || 'Compte bloqué par administrateur.' };
    }

    const now = nowSec();
    const serverId = `mobile-${String(params.serverHost || 'danael').replace(/[^a-zA-Z0-9.-]/g, '_')}`;
    const srv = this.ensureServer(serverId, params.serverHost);
    srv.name = params.serverName || params.serverHost || srv.name;
    srv.lastSeenAt = now;
    srv.packetsReceived += 1;

    const sessionId = params.sessionId || `mob_${uname}`;
    const key = `${serverId}:${sessionId}`;
    const existing = this.data.active_sessions.find((s) => s.key === key);
    const rxVal = Math.max(0, Math.floor(Number(params.rxBytes || 0)));
    const txVal = Math.max(0, Math.floor(Number(params.txBytes || 0)));
    const rIp = cleanIp(params.remoteIp);

    const userCounters = this.getLastCountersForUser(uname);
    const deltaRes = accumulateSessionDelta(userCounters[sessionId], {
      rx: rxVal,
      tx: txVal,
      seq: 0,
      tsSec: now,
    });
    if (!deltaRes.accepted) {
      if (deltaRes.ignoredReason === 'outlier_over_50gb') {
        this.onLog?.('WARNING', `[Usage] Valeur mobile aberrante (>50 Go) ignorée pour ${uname} (${sessionId}).`, usage.ownerId);
      }
      return { blocked: false };
    }
    if (deltaRes.nextCounter) {
      userCounters[sessionId] = deltaRes.nextCounter;
    }
    const dRx = deltaRes.dRx;
    const dTx = deltaRes.dTx;

    const usageMeta = {
      sessionId,
      serverHost: params.serverHost,
      platform: params.platform || 'mobile',
      engine: params.engine || '',
      startedAt: existing?.startedAt || now,
      tsSec: now,
    };

    if (params.state === 'connected' || params.state === 'reconnecting') {
      if (existing) {
        existing.lastSeenAt = now;
        existing.uncertain = false;
        existing.rxBytes = rxVal;
        existing.txBytes = txVal;
        if (rIp) existing.remoteIp = rIp;
        this.updateLiveSpeed(existing, usage, dRx, dTx, params.downloadMbps, params.uploadMbps, params.pingMs);
      } else {
        const createdSess: ActiveSshSession = {
          key,
          sessionId,
          serverId,
          serverHost: params.serverHost,
          sshUsername: uname,
          remoteIp: rIp,
          startedAt: now,
          lastSeenAt: now,
          rxBytes: rxVal,
          txBytes: txVal,
          source: 'mobile',
          uncertain: false,
          seq: 0,
        };
        this.updateLiveSpeed(createdSess, usage, dRx, dTx, params.downloadMbps, params.uploadMbps, params.pingMs);
        this.data.active_sessions.push(createdSess);
        usage.lastConnectedAt = now;
        this.recordEvent({
          eventId: `mob-conn-${key}-${now}`,
          seq: 0,
          type: 'connect',
          serverId,
          serverHost: params.serverHost,
          sshUsername: uname,
          sessionId,
          remoteIp: rIp,
          rxBytes: 0,
          txBytes: 0,
          source: 'mobile',
          detail: `Tunnel mobile actif (${params.serverHost})`,
          ts: now,
        });
      }
      const blocked = this.applyUsageAndAutoBlock(usage, dRx, dTx, serverId, rIp, now, usageMeta);
      this.save(true);
      return { blocked, reason: blocked ? usage.blockedReason : undefined };
    }

    if (params.state === 'disconnected' || params.state === 'error') {
      const hadSession = Boolean(existing);
      this.data.active_sessions = this.data.active_sessions.filter((s) => s.key !== key);
      usage.downloadMbps = 0;
      usage.uploadMbps = 0;
      if (hadSession) {
        usage.lastDisconnectedAt = now;
        this.recordEvent({
          eventId: `mob-disc-${key}-${now}`,
          seq: 0,
          type: 'disconnect',
          serverId,
          serverHost: params.serverHost,
          sshUsername: uname,
          sessionId,
          remoteIp: rIp,
          rxBytes: dRx,
          txBytes: dTx,
          source: 'mobile',
          detail: `Tunnel mobile fermé (${params.state})`,
          ts: now,
        });
      }
      const blocked = this.applyUsageAndAutoBlock(usage, dRx, dTx, serverId, rIp, now, usageMeta);
      this.save(true);
      return { blocked, reason: blocked ? usage.blockedReason : undefined };
    }

    return { blocked: false };
  }

  sweepStaleSessions(nowOverrideSec?: number): { markedUnknown: number; expired: number; purgedCounters: number } {
    const now = nowOverrideSec ?? nowSec();
    let markedUnknown = 0;
    let expired = 0;
    const kept: ActiveSshSession[] = [];

    for (const sess of this.data.active_sessions) {
      const age = now - Number(sess.lastSeenAt || sess.startedAt || 0);
      if (age >= STALE_EXPIRE_SEC) {
        expired += 1;
        const usage = this.ensureAccountUsage(sess.sshUsername, sess.serverHost);
        usage.lastDisconnectedAt = now;
        this.recordEvent({
          eventId: `expire-${sess.key}-${now}`,
          seq: sess.seq,
          type: 'disconnect',
          serverId: sess.serverId,
          serverHost: sess.serverHost,
          sshUsername: sess.sshUsername,
          sessionId: sess.sessionId,
          remoteIp: sess.remoteIp,
          rxBytes: 0,
          txBytes: 0,
          source: 'system',
          detail: `Session expirée automatiquement (${age}s sans signal UDP/heartbeat)`,
          ts: now,
        });
        continue;
      }
      if (age >= STALE_UNKNOWN_SEC && !sess.uncertain) {
        sess.uncertain = true;
        markedUnknown += 1;
      }
      kept.push(sess);
    }

    const purgedCounters = this.data.last_counters
      ? purgeExpiredSessionCounters(this.data.last_counters, now)
      : 0;

    if (markedUnknown > 0 || expired > 0 || purgedCounters > 0) {
      this.data.active_sessions = kept;
      this.save(markedUnknown > 0 || expired > 0);
    }
    return { markedUnknown, expired, purgedCounters };
  }

  isAccountBlocked(sshUsername: string): { blocked: boolean; reason: string } {
    const uname = String(sshUsername || '').trim();
    if (!uname) return { blocked: false, reason: '' };
    const rec = this.data.account_usage[uname];
    if (!rec) return { blocked: false, reason: '' };
    return { blocked: Boolean(rec.blocked), reason: rec.blockedReason || '' };
  }

  canManageUsageAccount(user: YbUser, usage?: AccountUsageRecord | null): boolean {
    if (!usage) return false;
    if (user.role === 'admin') return true;
    if (usage.ownerId != null && Number(usage.ownerId) === user.id) return true;
    if (user.telegramChatId && usage.telegramChatId && String(usage.telegramChatId) === String(user.telegramChatId)) {
      return true;
    }
    return false;
  }

  blockAccount(sshUsername: string, reason = 'Bloqué manuellement par administrateur', actorName = 'admin'): AccountUsageRecord {
    const now = nowSec();
    const usage = this.ensureAccountUsage(sshUsername);
    usage.blocked = true;
    usage.blockedReason = reason.trim() || 'Bloqué par administrateur';
    usage.blockedAt = now;
    const killed = this.data.active_sessions.filter((s) => s.sshUsername === usage.sshUsername);
    this.data.active_sessions = this.data.active_sessions.filter((s) => s.sshUsername !== usage.sshUsername);
    if (killed.length) usage.lastDisconnectedAt = now;

    this.recordEvent({
      eventId: `block-${usage.sshUsername}-${now}`,
      seq: 0,
      type: 'manual_block',
      serverId: usage.lastServerId || 'system',
      serverHost: usage.serverAddress || '',
      sshUsername: usage.sshUsername,
      sessionId: '',
      remoteIp: usage.lastRemoteIp || '',
      rxBytes: 0,
      txBytes: 0,
      source: 'system',
      detail: `Bloqué par ${actorName} (${usage.blockedReason})`,
      ts: now,
    });
    this.onLog?.('WARNING', `[Supervision] Compte ${usage.sshUsername} bloqué par ${actorName} : ${usage.blockedReason}`, usage.ownerId);
    this.save(true);
    return { ...usage };
  }

  findUsageRecordByName(rawUsername: string): AccountUsageRecord | undefined {
    const raw = String(rawUsername || '').trim();
    if (!raw) return undefined;
    if (this.data.account_usage[raw]) return this.data.account_usage[raw];
    if (this.data.account_usage[`danaelssh-${raw}`]) return this.data.account_usage[`danaelssh-${raw}`];
    const q = raw.toLowerCase();
    return Object.values(this.data.account_usage).find(
      (u) => u.sshUsername.toLowerCase() === q || u.sshUsername.toLowerCase() === `danaelssh-${q}`
    );
  }

  unblockAccount(sshUsername: string, actorName = 'admin'): AccountUsageRecord {
    const now = nowSec();
    const usage = this.ensureAccountUsage(sshUsername);
    const snap = getPeriodUsageSnapshot(usage, now, this.timeZone);
    usage.blocked = false;
    usage.blockedReason = '';
    usage.blockedAt = null;
    if (usage.bandwidthLimitBytes > 0 && snap.periodBytes >= usage.bandwidthLimitBytes) {
      usage.bandwidthLimitBytes = 0;
      usage.lastQuotaAlertPct = 0;
    }
    this.recordEvent({
      eventId: `unblock-${usage.sshUsername}-${now}`,
      seq: 0,
      type: 'manual_unblock',
      serverId: usage.lastServerId || 'system',
      serverHost: usage.serverAddress || '',
      sshUsername: usage.sshUsername,
      sessionId: '',
      remoteIp: usage.lastRemoteIp || '',
      rxBytes: 0,
      txBytes: 0,
      source: 'system',
      detail: `Débloqué par ${actorName}`,
      ts: now,
    });
    this.onLog?.('INFO', `[Supervision] Compte ${usage.sshUsername} débloqué par ${actorName}.`, usage.ownerId);
    this.save(true);
    return { ...usage };
  }

  setBandwidthLimit(
    sshUsername: string,
    limitBytes: number,
    actorName = 'admin',
    period?: QuotaPeriod
  ): AccountUsageRecord {
    const now = nowSec();
    const cleanLimit = Math.max(0, Math.floor(Number(limitBytes || 0)));
    const usage = this.ensureAccountUsage(sshUsername);
    usage.bandwidthLimitBytes = cleanLimit;
    if (period === 'total' || period === 'daily' || period === 'monthly') {
      usage.quotaPeriod = period;
    }
    const evalRes = evaluateQuotaAndAlerts(usage, now, this.timeZone, 0);
    if (evalRes.quotaAlertPct === 80 || evalRes.quotaAlertPct === 100) {
      try {
        this.onUsageAlert?.({
          kind: evalRes.quotaAlertPct === 100 ? 'quota_100' : 'quota_80',
          sshUsername: usage.sshUsername,
          ownerId: usage.ownerId,
          ownerName: usage.ownerName,
          telegramChatId: usage.telegramChatId,
          periodBytes: evalRes.periodBytes,
          quotaBytes: cleanLimit,
          quotaPeriod: usage.quotaPeriod || 'total',
          pct: evalRes.quotaPct,
        });
      } catch {
        // non-fatal
      }
    }
    if (cleanLimit === 0 || evalRes.periodBytes < cleanLimit) {
      if (usage.blocked && usage.blockedReason.startsWith('Quota')) {
        usage.blocked = false;
        usage.blockedReason = '';
        usage.blockedAt = null;
      }
      usage.lastQuotaAlertPct = evalRes.quotaPct && evalRes.quotaPct >= 80 ? 80 : 0;
    }
    if (cleanLimit > 0 && evalRes.periodBytes >= cleanLimit && !usage.blocked) {
      usage.blocked = true;
      usage.blockedReason = `Quota dépassé (${formatFrenchBytes(evalRes.periodBytes)} / ${formatFrenchBytes(cleanLimit)})`;
      usage.blockedAt = now;
      usage.lastQuotaAlertPct = 100;
      this.data.active_sessions = this.data.active_sessions.filter((s) => s.sshUsername !== usage.sshUsername);
      this.recordEvent({
        eventId: `quota-${usage.sshUsername}-${now}`,
        seq: 0,
        type: 'quota_exceeded',
        serverId: usage.lastServerId || 'system',
        serverHost: usage.serverAddress || '',
        sshUsername: usage.sshUsername,
        sessionId: '',
        remoteIp: usage.lastRemoteIp || '',
        rxBytes: usage.rxBytes,
        txBytes: usage.txBytes,
        source: 'system',
        detail: usage.blockedReason,
        ts: now,
      });
    }
    this.onLog?.(
      'INFO',
      `[Quota] Limite pour ${usage.sshUsername} (${usage.quotaPeriod || 'total'}) : ${cleanLimit > 0 ? formatFrenchBytes(cleanLimit) : 'Illimitée'} par ${actorName}.`,
      usage.ownerId
    );
    this.save(true);
    return { ...usage };
  }

  resetAccountUsage(sshUsername: string, actorName = 'admin'): AccountUsageRecord {
    const now = nowSec();
    const found = this.findUsageRecordByName(sshUsername);
    const usage = found || this.ensureAccountUsage(sshUsername);
    usage.rxBytes = 0;
    usage.txBytes = 0;
    usage.totalRx = 0;
    usage.totalTx = 0;
    usage.totalBytes = 0;
    usage.since = now;
    usage.daily = {};
    usage.monthly = {};
    usage.hourly = {};
    usage.sessions = [];
    usage.lastQuotaAlertPct = 0;
    usage.lastQuotaAlertPeriodKey = '';
    usage.lastHourlyAlertKey = '';
    if (this.data.last_counters) {
      delete this.data.last_counters[usage.sshUsername];
    }
    if (usage.blocked && usage.blockedReason.startsWith('Quota')) {
      usage.blocked = false;
      usage.blockedReason = '';
      usage.blockedAt = null;
    }
    this.recordEvent({
      eventId: `reset-usage-${usage.sshUsername}-${now}`,
      seq: 0,
      type: 'usage',
      serverId: usage.lastServerId || 'system',
      serverHost: usage.serverAddress || '',
      sshUsername: usage.sshUsername,
      sessionId: '',
      remoteIp: '',
      rxBytes: 0,
      txBytes: 0,
      source: 'system',
      detail: `Compteurs de consommation remis à zéro par ${actorName}`,
      ts: now,
    });
    this.onLog?.('INFO', `[Usage] Compteurs de ${usage.sshUsername} remis à zéro par ${actorName}.`, usage.ownerId);
    this.save(true);
    return { ...usage };
  }

  getAccountViewsForUser(user: YbUser | null, roleOverride?: UserRole, telegramChatId?: string): AccountSupervisionView[] {
    const now = nowSec();
    const effectiveRole: UserRole = user ? user.role : roleOverride || 'public';
    const isAdmin = effectiveRole === 'admin';
    const out: AccountSupervisionView[] = [];

    for (const usage of Object.values(this.data.account_usage)) {
      if (!isAdmin) {
        if (user) {
          if (!this.canManageUsageAccount(user, usage)) continue;
        } else if (telegramChatId) {
          if (String(usage.telegramChatId) !== String(telegramChatId)) continue;
        } else {
          continue;
        }
      }

      const periodSnap = getPeriodUsageSnapshot(usage, now, this.timeZone);
      const sessions = this.data.active_sessions.filter((s) => s.sshUsername === usage.sshUsername);
      const freshSessions = sessions.filter((s) => !s.uncertain);
      let status: AccountConnectionStatus = 'DÉCONNECTÉ';
      if (freshSessions.length > 0) status = 'CONNECTÉ';
      else if (sessions.length > 0) status = 'ÉTAT INCONNU';

      const earliestStart = sessions.length
        ? Math.min(...sessions.map((s) => Number(s.startedAt || now)))
        : 0;
      const durationSec = sessions.length && earliestStart > 0 ? Math.max(0, now - earliestStart) : 0;
      const showIp = effectiveRole === 'admin' || (user && usage.ownerId === user.id);
      const nowMs = Date.now();
      const freshSpeed = (s: ActiveSshSession) => s.lastSpeedAt && nowMs - s.lastSpeedAt <= 25_000;
      const dlMbps = Math.round(
        sessions.reduce((acc, s) => acc + (freshSpeed(s) ? Number(s.downloadMbps || 0) : 0), 0) * 100
      ) / 100;
      const ulMbps = Math.round(
        sessions.reduce((acc, s) => acc + (freshSpeed(s) ? Number(s.uploadMbps || 0) : 0), 0) * 100
      ) / 100;
      const bestPing = sessions.reduce<number | null>((best, s) => {
        if (s.pingMs == null || !Number.isFinite(Number(s.pingMs))) return best;
        return best == null ? Number(s.pingMs) : Math.min(best, Number(s.pingMs));
      }, null);

      out.push({
        sshUsername: usage.sshUsername,
        ownerId: usage.ownerId,
        ownerName: usage.ownerName,
        ownerRole: usage.ownerRole,
        telegramChatId: usage.telegramChatId,
        serverId: sessions[0]?.serverId || usage.lastServerId || '—',
        serverAddress: sessions[0]?.serverHost || usage.serverAddress || '—',
        status,
        blocked: Boolean(usage.blocked),
        blockedReason: usage.blockedReason || '',
        blockedAt: usage.blockedAt,
        lastConnectedAt: usage.lastConnectedAt,
        lastDisconnectedAt: usage.lastDisconnectedAt,
        lastActivityAt: usage.lastActivityAt,
        connectionDurationSec: durationSec,
        remoteIp: showIp ? (sessions[0]?.remoteIp || usage.lastRemoteIp || '') : '',
        activeSessionsCount: sessions.length,
        activeSessions: sessions.map((s) => ({
          sessionId: s.sessionId,
          serverId: s.serverId,
          serverHost: s.serverHost,
          remoteIp: showIp ? s.remoteIp : '',
          startedAt: s.startedAt,
          lastSeenAt: s.lastSeenAt,
          rxBytes: s.rxBytes,
          txBytes: s.txBytes,
          downloadMbps: freshSpeed(s) ? Number(s.downloadMbps || 0) : 0,
          uploadMbps: freshSpeed(s) ? Number(s.uploadMbps || 0) : 0,
          pingMs: s.pingMs ?? null,
          uncertain: s.uncertain,
          source: s.source,
        })),
        rxBytes: periodSnap.totalRx,
        txBytes: periodSnap.totalTx,
        totalBytes: periodSnap.totalBytes,
        downloadMbps: status === 'CONNECTÉ' ? dlMbps : 0,
        uploadMbps: status === 'CONNECTÉ' ? ulMbps : 0,
        pingMs: bestPing ?? (usage.pingMs ?? null),
        todayBytes: periodSnap.todayBytes,
        monthBytes: periodSnap.monthBytes,
        since: usage.since || now,
        quotaPeriod: periodSnap.quotaPeriod,
        bandwidthLimitBytes: periodSnap.quotaBytes,
        usagePct: periodSnap.quotaPct,
      });
    }

    const order: Record<AccountConnectionStatus, number> = {
      'CONNECTÉ': 0,
      'ÉTAT INCONNU': 1,
      'DÉCONNECTÉ': 2,
    };
    out.sort((a, b) => {
      if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
      return (b.lastActivityAt || 0) - (a.lastActivityAt || 0);
    });
    return out;
  }

  getOverviewForUser(user: YbUser | null, roleOverride?: UserRole, telegramChatId?: string) {
    this.recomputeServerCounters();
    const accounts = this.getAccountViewsForUser(user, roleOverride, telegramChatId);
    const allowedUsernames = new Set(accounts.map((a) => a.sshUsername));
    const isAdmin = (user ? user.role : roleOverride || 'public') === 'admin';

    const sessions = isAdmin
      ? this.data.active_sessions
      : this.data.active_sessions.filter((s) => allowedUsernames.has(s.sshUsername));

    const events = (isAdmin
      ? this.data.connection_events
      : this.data.connection_events.filter((e) => allowedUsernames.has(e.sshUsername))
    ).slice(0, 120);

    const connectedCount = accounts.filter((a) => a.status === 'CONNECTÉ').length;
    const unknownCount = accounts.filter((a) => a.status === 'ÉTAT INCONNU').length;
    const disconnectedCount = accounts.filter((a) => a.status === 'DÉCONNECTÉ').length;
    const blockedCount = accounts.filter((a) => a.blocked).length;
    const totalRxBytes = accounts.reduce((acc, a) => acc + a.rxBytes, 0);
    const totalTxBytes = accounts.reduce((acc, a) => acc + a.txBytes, 0);
    const totalDownloadMbps = Math.round(accounts.reduce((acc, a) => acc + (a.downloadMbps || 0), 0) * 100) / 100;
    const totalUploadMbps = Math.round(accounts.reduce((acc, a) => acc + (a.uploadMbps || 0), 0) * 100) / 100;

    return {
      stats: {
        totalAccounts: accounts.length,
        connectedCount,
        disconnectedCount,
        unknownCount,
        blockedCount,
        activeSessionsCount: sessions.length,
        totalRxBytes,
        totalTxBytes,
        totalBytes: totalRxBytes + totalTxBytes,
        totalDownloadMbps,
        totalUploadMbps,
      },
      receiver: isAdmin ? this.getReceiverStatus() : { udpListening: this.udpListening, udpPort: this.udpPort },
      servers: this.data.servers,
      accounts,
      sessions: sessions.map((s) => ({
        ...s,
        remoteIp: isAdmin ? s.remoteIp : '',
      })),
      events: events.map((e) => ({
        ...e,
        remoteIp: isAdmin ? e.remoteIp : '',
      })),
    };
  }

  getUsageListForUser(
    user: YbUser | null,
    roleOverride?: UserRole,
    telegramChatId?: string,
    nowOverrideSec?: number
  ) {
    const now = nowOverrideSec ?? nowSec();
    const effectiveRole: UserRole = user ? user.role : roleOverride || 'public';
    const isAdmin = effectiveRole === 'admin';
    const nowMs = Date.now();
    const accounts: Array<{
      user: string;
      label: string;
      ownerId: number | null;
      ownerName: string;
      ownerRole: UserRole;
      serverAddress: string;
      status: AccountConnectionStatus;
      blocked: boolean;
      blockedReason: string;
      totalRx: number;
      totalTx: number;
      totalBytes: number;
      todayRx: number;
      todayTx: number;
      todayBytes: number;
      monthRx: number;
      monthTx: number;
      monthBytes: number;
      quotaBytes: number;
      quotaPeriod: QuotaPeriod;
      quotaPct: number | null;
      periodBytes: number;
      since: number;
      lastActivityAt: number | null;
      downloadMbps: number;
      uploadMbps: number;
      pingMs: number | null;
    }> = [];

    for (const usage of Object.values(this.data.account_usage)) {
      if (!isAdmin) {
        if (user) {
          if (!this.canManageUsageAccount(user, usage)) continue;
        } else if (telegramChatId) {
          if (String(usage.telegramChatId) !== String(telegramChatId)) continue;
        } else {
          continue;
        }
      }
      const snap = getPeriodUsageSnapshot(usage, now, this.timeZone);
      const sessions = this.data.active_sessions.filter((s) => s.sshUsername === usage.sshUsername);
      const fresh = sessions.filter((s) => !s.uncertain);
      const status: AccountConnectionStatus =
        fresh.length > 0 ? 'CONNECTÉ' : sessions.length > 0 ? 'ÉTAT INCONNU' : 'DÉCONNECTÉ';
      const freshSpeed = (s: ActiveSshSession) => s.lastSpeedAt && nowMs - s.lastSpeedAt <= 25_000;
      const dlMbps =
        status === 'CONNECTÉ'
          ? Math.round(sessions.reduce((acc, s) => acc + (freshSpeed(s) ? Number(s.downloadMbps || 0) : 0), 0) * 100) / 100
          : 0;
      const ulMbps =
        status === 'CONNECTÉ'
          ? Math.round(sessions.reduce((acc, s) => acc + (freshSpeed(s) ? Number(s.uploadMbps || 0) : 0), 0) * 100) / 100
          : 0;
      const pingMs = sessions[0]?.pingMs ?? usage.pingMs ?? null;

      accounts.push({
        user: usage.sshUsername,
        label: usage.ownerName ? `${usage.sshUsername} (${usage.ownerName})` : usage.sshUsername,
        ownerId: usage.ownerId,
        ownerName: usage.ownerName || 'admin',
        ownerRole: usage.ownerRole,
        serverAddress: sessions[0]?.serverHost || usage.serverAddress || '—',
        status,
        blocked: Boolean(usage.blocked),
        blockedReason: usage.blockedReason || '',
        totalRx: snap.totalRx,
        totalTx: snap.totalTx,
        totalBytes: snap.totalBytes,
        todayRx: snap.todayRx,
        todayTx: snap.todayTx,
        todayBytes: snap.todayBytes,
        monthRx: snap.monthRx,
        monthTx: snap.monthTx,
        monthBytes: snap.monthBytes,
        quotaBytes: snap.quotaBytes,
        quotaPeriod: snap.quotaPeriod,
        quotaPct: snap.quotaPct,
        periodBytes: snap.periodBytes,
        since: usage.since || now,
        lastActivityAt: usage.lastActivityAt,
        downloadMbps: dlMbps,
        uploadMbps: ulMbps,
        pingMs,
      });
    }

    accounts.sort((a, b) => b.totalBytes - a.totalBytes);
    const summary = {
      timeZone: this.timeZone,
      accountsCount: accounts.length,
      blockedCount: accounts.filter((a) => a.blocked).length,
      onlineCount: accounts.filter((a) => a.status === 'CONNECTÉ').length,
      totalRx: accounts.reduce((acc, a) => acc + a.totalRx, 0),
      totalTx: accounts.reduce((acc, a) => acc + a.totalTx, 0),
      totalBytes: accounts.reduce((acc, a) => acc + a.totalBytes, 0),
      todayBytes: accounts.reduce((acc, a) => acc + a.todayBytes, 0),
      monthBytes: accounts.reduce((acc, a) => acc + a.monthBytes, 0),
      totalDownloadMbps: Math.round(accounts.reduce((acc, a) => acc + (a.downloadMbps || 0), 0) * 100) / 100,
      totalUploadMbps: Math.round(accounts.reduce((acc, a) => acc + (a.uploadMbps || 0), 0) * 100) / 100,
      top5: accounts.slice(0, 5).map((a) => ({
        user: a.user,
        totalBytes: a.totalBytes,
        todayBytes: a.todayBytes,
        monthBytes: a.monthBytes,
        status: a.status,
      })),
    };
    return { summary, accounts };
  }

  getUsageDetailForUser(
    user: YbUser | null,
    targetUsername: string,
    roleOverride?: UserRole,
    telegramChatId?: string,
    nowOverrideSec?: number
  ) {
    const now = nowOverrideSec ?? nowSec();
    const listRes = this.getUsageListForUser(user, roleOverride, telegramChatId, now);
    const q = String(targetUsername || '').trim().toLowerCase();
    const summaryItem =
      listRes.accounts.find((a) => a.user.toLowerCase() === q) ||
      listRes.accounts.find((a) => a.user.toLowerCase() === `danaelssh-${q}`);
    if (!summaryItem) return null;
    const raw = this.data.account_usage[summaryItem.user];
    if (!raw) return null;
    ensureUsageShape(raw, now);

    const isAdmin = (user ? user.role : roleOverride || 'public') === 'admin';
    const daily = getLastNDaysSeries(raw, 30, now, this.timeZone);
    const monthly = getLastNMonthsSeries(raw, 12, now, this.timeZone);
    const sessions = (raw.sessions || []).slice(0, 100).map((s) => ({
      ...s,
      remoteIp: isAdmin || (user && raw.ownerId === user.id) ? s.remoteIp : '',
    }));
    return {
      account: summaryItem,
      daily,
      monthly,
      sessions,
    };
  }

  exportUsageCsv(user: YbUser, nowOverrideSec?: number): string {
    const { accounts } = this.getUsageListForUser(user, undefined, undefined, nowOverrideSec);
    const header = ['user', 'total_rx', 'total_tx', 'total', 'today', 'month', 'quota', 'since'].join(',');
    const rows = accounts.map((a) =>
      [
        escapeCsvCell(a.user),
        escapeCsvCell(a.totalRx),
        escapeCsvCell(a.totalTx),
        escapeCsvCell(a.totalBytes),
        escapeCsvCell(a.todayBytes),
        escapeCsvCell(a.monthBytes),
        escapeCsvCell(a.quotaBytes > 0 ? `${a.quotaBytes} (${a.quotaPeriod})` : '0'),
        escapeCsvCell(new Date((a.since || 0) * 1000).toISOString()),
      ].join(',')
    );
    return [header, ...rows].join('\n');
  }

  getTopConsumers(
    user: YbUser | null,
    scope: 'day' | 'month' | 'total' = 'total',
    limit = 10,
    roleOverride?: UserRole,
    telegramChatId?: string
  ) {
    const { accounts } = this.getUsageListForUser(user, roleOverride, telegramChatId);
    const sorted = accounts.slice().sort((a, b) => {
      const av = scope === 'day' ? a.todayBytes : scope === 'month' ? a.monthBytes : a.totalBytes;
      const bv = scope === 'day' ? b.todayBytes : scope === 'month' ? b.monthBytes : b.totalBytes;
      return bv - av;
    });
    return sorted.slice(0, Math.max(1, Math.min(50, limit)));
  }

  setDailyReportSubscription(chatId: string, enabled: boolean): string[] {
    const clean = String(chatId || '').trim();
    if (!clean) return this.data.daily_report_subscribers || [];
    const set = new Set(this.data.daily_report_subscribers || []);
    if (enabled) set.add(clean);
    else set.delete(clean);
    this.data.daily_report_subscribers = Array.from(set);
    this.save(false);
    return this.data.daily_report_subscribers;
  }

  getDailyReportSubscribers(): string[] {
    return Array.isArray(this.data.daily_report_subscribers) ? this.data.daily_report_subscribers.slice() : [];
  }

  getLastDailyReportDay(): string {
    return String(this.data.last_daily_report_day || '');
  }

  markDailyReportSent(dayKey: string): void {
    this.data.last_daily_report_day = dayKey;
    this.save(false);
  }

  getUsageTimeZone(): string {
    return this.timeZone;
  }

  // ===== UDP HYSTERIA / UDP CUSTOM & SSH+UDP SERVER GENERATOR =====

  generateHysteriaConfig(input: {
    name?: string;
    version?: 'v2' | 'v1';
    protocolMode?: UdpProtocolMode;
    serverHost: string;
    port?: number;
    sshPort?: number;
    portHopping?: string;
    username?: string;
    authPassword?: string;
    password?: string;
    obfsType?: 'salamander' | 'none';
    obfsPassword?: string;
    sni?: string;
    insecure?: boolean;
    upMbps?: number;
    downMbps?: number;
    alpn?: string;
    udpIntervalSec?: number;
    udpBufferKb?: number;
    udpMtu?: number;
    badVpnPort?: number;
    dnsUdpForward?: boolean;
    enableBinding?: boolean;
    startPort?: number;
    endPort?: number;
    senderCounter?: number;
    receiverCounter?: number;
    sourceAccountId?: number | null;
    distribution?: string;
    backend?: string;
    sshPayload?: string;
    expiresDays?: number;
    expiresDate?: string;
    owner?: { id?: number | null; username?: string; role?: UserRole };
  }): HysteriaConfigRecord {
    const rawMode = String(input.protocolMode || '').toLowerCase();
    const protocolMode: UdpProtocolMode =
      rawMode === 'zivpn' ||
      rawMode === 'udp_custom' ||
      rawMode === 'ssh_udp' ||
      rawMode === 'hysteria1' ||
      rawMode === 'hysteria2'
        ? (rawMode as UdpProtocolMode)
        : input.version === 'v1'
          ? 'hysteria1'
          : input.version === 'v2'
            ? 'hysteria2'
            : 'udp_custom';
    const version: 'v2' | 'v1' =
      protocolMode === 'hysteria1' || protocolMode === 'zivpn' || input.version === 'v1' ? 'v1' : 'v2';

    const srvInfo = this.getUdpServerInfo();
    const serverHost = String(input.serverHost || srvInfo.host || '').trim();
    if (!serverHost || !/^[a-zA-Z0-9.-]+$/.test(serverHost)) {
      throw new Error('Adresse serveur UDP invalide.');
    }
    const isZivpnMode = protocolMode === 'zivpn';
    const isCustomMode = protocolMode === 'udp_custom' || protocolMode === 'ssh_udp';
    const defaultPort = isZivpnMode
      ? srvInfo.zivpnPort || 5667
      : isCustomMode
        ? srvInfo.udpPort || this.getUdpCustomPort()
        : parseEnvPort(process.env.HYSTERIA_DEFAULT_PORT, 443, [22, 6000]);
    const port = Math.max(1, Math.min(65535, Math.floor(Number(input.port || defaultPort))));
    const sshPort = Math.max(1, Math.min(65535, Math.floor(Number(input.sshPort || 80))));
    const enableBinding = Boolean(input.enableBinding ?? false);
    const startPort = Math.max(1, Math.min(65535, Math.floor(Number(input.startPort || srvInfo.defaultStartPort || 6000))));
    const endPort = Math.max(startPort, Math.min(65535, Math.floor(Number(input.endPort || srvInfo.defaultEndPort || 19999))));
    const senderCounter = Math.max(1, Math.min(255, Math.floor(Number(input.senderCounter || 1))));
    const receiverCounter = Math.max(1, Math.min(255, Math.floor(Number(input.receiverCounter || 1))));
    const portHopping = String(
      input.portHopping ||
        (isCustomMode || isZivpnMode ? `${startPort}-${endPort}` : process.env.HYSTERIA_DEFAULT_PORT_HOPPING || '20000-50000')
    ).trim();
    const username =
      String(input.username || '').trim() ||
      (isZivpnMode ? `ziv-${crypto.randomBytes(3).toString('hex')}` : `yb-udp-${crypto.randomBytes(3).toString('hex')}`);
    const authPassword =
      String(input.password || input.authPassword || '').trim() ||
      crypto.randomBytes(8).toString('base64url');
    const zivpnObfs = String(input.obfsPassword || srvInfo.zivpnObfs || 'zivpn').trim() || 'zivpn';
    const obfsType: 'salamander' | 'none' = isZivpnMode ? 'none' : input.obfsType === 'none' ? 'none' : 'salamander';
    const obfsPassword = isZivpnMode
      ? zivpnObfs
      : obfsType === 'salamander'
        ? String(input.obfsPassword || '').trim() || crypto.randomBytes(8).toString('base64url')
        : '';
    const sni = String(input.sni || serverHost).trim();
    const insecure = Boolean(input.insecure ?? true);
    const upMbps = Math.max(1, Math.min(1000, Math.floor(Number(input.upMbps || 30))));
    const downMbps = Math.max(1, Math.min(2000, Math.floor(Number(input.downMbps || 100))));
    const alpn = String(input.alpn || 'h3').trim() || 'h3';
    const udpIntervalSec = Math.max(1, Math.min(120, Math.floor(Number(input.udpIntervalSec || 15))));
    const udpBufferKb = Math.max(32, Math.min(4096, Math.floor(Number(input.udpBufferKb || 256))));
    const udpMtu = Math.max(512, Math.min(1500, Math.floor(Number(input.udpMtu || 1400))));
    const badVpnPort = Math.max(1, Math.min(65535, Math.floor(Number(input.badVpnPort || 7300))));
    const dnsUdpForward = input.dnsUdpForward !== false;
    const label = String(input.name || `YoungBoy-${protocolMode.toUpperCase()}-${serverHost}`).trim().slice(0, 64);

    const rawExpDate = String(input.expiresDate || '').trim();
    let expiresAtMs = 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawExpDate)) {
      const parsedMs = Date.parse(`${rawExpDate}T23:59:59Z`);
      if (Number.isFinite(parsedMs) && parsedMs > Date.now() - 86_400_000) {
        expiresAtMs = parsedMs;
      }
    }
    if (!expiresAtMs) {
      const days = Math.max(1, Math.min(365, Math.floor(Number(input.expiresDays || 4) || 4)));
      expiresAtMs = Date.now() + days * 86_400_000;
    }
    const expiresDate = new Date(expiresAtMs).toISOString().slice(0, 10);

    const socksIpTarget = net.isIPv4(serverHost) ? serverHost : srvInfo.resolvedIpv4 || serverHost;
    const socksTunnelSummary = [
      'UDP Request Type: Custom server',
      `Enable Binding: ${enableBinding ? 'ON' : 'OFF'}`,
      `Server IP: ${socksIpTarget}`,
      `Server Port: ${port}`,
      `Username: ${username}`,
      `Password: ${authPassword}`,
      `Start Port (1-65535): ${startPort}`,
      `End Port (1-65535): ${endPort}`,
      `Sender Counter (1-255): ${senderCounter}`,
      `Receiver Counter (1-255): ${receiverCounter}`,
      `Expire: ${expiresDate}`,
    ].join('\n');

    const zivpnSummary = [
      '✅ TUNNEL ZIVPN CRÉÉ',
      '━━━━━━━━━━━━━━━━━━',
      `🔑 Mot de passe: ${authPassword}`,
      `📅 Expire: ${expiresDate}`,
      `🌐 Serveur: ${serverHost}:${port}`,
      `🔌 Ports UDP: ${portHopping}`,
    ].join('\n');

    const zivpnUri = `zivpn://:${encodeURIComponent(authPassword)}@${serverHost}:${port}?obfs=${encodeURIComponent(zivpnObfs)}&mport=${encodeURIComponent(portHopping)}&user=${encodeURIComponent(username)}#${encodeURIComponent(label)}`;

    // Build udpcustom:// URI usable across UDP Custom / SSH+UDP / SocksTunnel clients
    const udpParams = new URLSearchParams({
      mode: protocolMode,
      sshport: String(sshPort),
      interval: String(udpIntervalSec),
      buffer: String(udpBufferKb),
      mtu: String(udpMtu),
      badvpn: String(badVpnPort),
      up: String(upMbps),
      down: String(downMbps),
      dns: dnsUdpForward ? '1' : '0',
      bind: enableBinding ? '1' : '0',
      startPort: String(startPort),
      endPort: String(endPort),
      sender: String(senderCounter),
      receiver: String(receiverCounter),
    });
    if (portHopping && /^\d+-\d+$/.test(portHopping)) udpParams.set('mport', portHopping);
    if (obfsType === 'salamander' && obfsPassword) {
      udpParams.set('obfs', 'salamander');
      udpParams.set('obfs-password', obfsPassword);
    }
    const udpCustomUri = `udpcustom://${encodeURIComponent(username)}:${encodeURIComponent(authPassword)}@${serverHost}:${port}?${udpParams.toString()}#${encodeURIComponent(label)}`;

    let uri = '';
    let clientConfig: Record<string, any>;

    if (isZivpnMode) {
      uri = zivpnUri;
      clientConfig = {
        mode: 'zivpn',
        name: label,
        server: `${serverHost}:${port}`,
        protocol: 'udp',
        obfs: zivpnObfs,
        auth: authPassword,
        auth_str: authPassword,
        username,
        password: authPassword,
        port_range: portHopping,
        expires: expiresDate,
        up_mbps: upMbps,
        down_mbps: downMbps,
        insecure: true,
        socks5: { listen: '127.0.0.1:10808' },
        zivpn: {
          serverIp: serverHost,
          udpPort: port,
          portRange: portHopping,
          password: authPassword,
          obfs: zivpnObfs,
          expires: expiresDate,
        },
      };
    } else if (isCustomMode) {
      uri = udpCustomUri;
      clientConfig = {
        mode: protocolMode,
        name: label,
        server: `${serverHost}:${port}`,
        server_address: serverHost,
        udp_port: port,
        ssh_port: sshPort,
        username,
        password: authPassword,
        port_hopping: portHopping,
        sockstunnel: {
          udpRequestType: 'Custom server',
          enableBinding,
          serverIp: socksIpTarget,
          username,
          password: authPassword,
          startPort,
          endPort,
          senderCounter,
          receiverCounter,
          udpPort: port,
        },
        udp: {
          keepalive_interval_sec: udpIntervalSec,
          buffer_kb: udpBufferKb,
          mtu: udpMtu,
          badvpn_udpgw_port: badVpnPort,
          dns_udp_forward: dnsUdpForward,
          up_mbps: upMbps,
          down_mbps: downMbps,
        },
        ...(obfsType === 'salamander' && obfsPassword
          ? { obfs: { type: 'salamander', password: obfsPassword } }
          : {}),
        socks5: { listen: '127.0.0.1:10808' },
      };
    } else if (version === 'v2') {
      const params = new URLSearchParams();
      params.set('user', username);
      if (obfsType === 'salamander' && obfsPassword) {
        params.set('obfs', 'salamander');
        params.set('obfs-password', obfsPassword);
      }
      if (sni) params.set('sni', sni);
      if (insecure) params.set('insecure', '1');
      if (portHopping && /^\d+-\d+$/.test(portHopping)) params.set('mport', portHopping);
      params.set('interval', String(udpIntervalSec));
      params.set('buffer', String(udpBufferKb));
      const authorityPort = portHopping && /^\d+-\d+$/.test(portHopping) ? `${port},${portHopping}` : String(port);
      uri = `hysteria2://${encodeURIComponent(authPassword)}@${serverHost}:${authorityPort}?${params.toString()}#${encodeURIComponent(label)}`;

      clientConfig = {
        mode: protocolMode,
        server: portHopping && /^\d+-\d+$/.test(portHopping) ? `${serverHost}:${port},${portHopping}` : `${serverHost}:${port}`,
        username,
        auth: authPassword,
        tls: { sni, insecure },
        bandwidth: { up: `${upMbps} mbps`, down: `${downMbps} mbps` },
        udp: {
          keepalive_interval_sec: udpIntervalSec,
          buffer_kb: udpBufferKb,
          mtu: udpMtu,
          dns_udp_forward: dnsUdpForward,
        },
        quic: { initStreamReceiveWindow: 8388608, maxStreamReceiveWindow: 8388608 },
        socks5: { listen: '127.0.0.1:10808' },
        http: { listen: '127.0.0.1:10809' },
        ...(obfsType === 'salamander' && obfsPassword
          ? { obfs: { type: 'salamander', salamander: { password: obfsPassword } } }
          : {}),
      };
    } else {
      const params = new URLSearchParams({
        protocol: 'udp',
        user: username,
        auth: authPassword,
        peer: sni,
        upmbps: String(upMbps),
        downmbps: String(downMbps),
        alpn,
        insecure: insecure ? '1' : '0',
        interval: String(udpIntervalSec),
        buffer: String(udpBufferKb),
      });
      if (obfsType === 'salamander' && obfsPassword) {
        params.set('obfs', 'xplus');
        params.set('obfsParam', obfsPassword);
      }
      uri = `hysteria://${serverHost}:${port}?${params.toString()}#${encodeURIComponent(label)}`;
      clientConfig = {
        mode: protocolMode,
        server: `${serverHost}:${port}`,
        protocol: 'udp',
        username,
        auth_str: authPassword,
        up_mbps: upMbps,
        down_mbps: downMbps,
        server_name: sni,
        insecure,
        alpn,
        udp: {
          keepalive_interval_sec: udpIntervalSec,
          buffer_kb: udpBufferKb,
          mtu: udpMtu,
        },
        ...(obfsPassword ? { obfs: obfsPassword } : {}),
        socks5: { listen: '127.0.0.1:10808' },
      };
    }

    const offlinePayload = {
      v: 1,
      mode: 'offline',
      label,
      sshhost: serverHost,
      port: sshPort,
      sshuser: username,
      sshpass: authPassword,
      front: serverHost,
      distribution: String(input.distribution || serverHost || 'd16l6nb4do0zu4.cloudfront.net'),
      backend: String(input.backend || 'crashlyticsreports-pa.googleapis.com'),
      payload: String(input.sshPayload || ''),
      fallbackHosts: [serverHost, 'm.batch.com', 'abessvpn.pagnol.xyz', 'www.peddygist.com'],
      protocolMode,
      udpConfig: {
        enabled: true,
        protocolMode,
        udpPort: port,
        portHopping,
        obfsType,
        obfsPassword,
        intervalSec: udpIntervalSec,
        bufferKb: udpBufferKb,
        mtu: udpMtu,
        upMbps,
        downMbps,
        badVpnPort,
        dnsUdpForward,
        enableBinding,
        startPort,
        endPort,
        senderCounter,
        receiverCounter,
      },
      smartSwitch: true,
      expiresAt: expiresAtMs,
    };
    const offlineCode = `ybvpn://offline/${Buffer.from(JSON.stringify(offlinePayload), 'utf8').toString('base64url')}`;

    const record: HysteriaConfigRecord = {
      id: crypto.randomBytes(6).toString('hex'),
      name: label,
      version,
      protocolMode,
      serverHost,
      port,
      sshPort,
      portHopping,
      username,
      password: authPassword,
      authPassword,
      obfsType,
      obfsPassword,
      sni,
      insecure,
      upMbps,
      downMbps,
      alpn,
      udpIntervalSec,
      udpBufferKb,
      udpMtu,
      badVpnPort,
      dnsUdpForward,
      enableBinding,
      startPort,
      endPort,
      senderCounter,
      receiverCounter,
      socksTunnelSummary,
      zivpnSummary,
      zivpnUri,
      sourceAccountId: input.sourceAccountId ?? null,
      uri,
      udpCustomUri,
      offlineCode,
      clientJson: JSON.stringify(clientConfig, null, 2),
      ownerId: input.owner?.id ?? null,
      ownerName: input.owner?.username || 'admin',
      ownerRole: input.owner?.role || 'admin',
      createdAt: nowSec(),
      expiresAt: expiresAtMs,
      expiresDate,
    };

    this.data.hysteria_configs.unshift(record);
    this.data.hysteria_configs = this.data.hysteria_configs.slice(0, 200);
    const usageRec = this.ensureAccountUsage(username, serverHost);
    if (input.owner?.id != null && usageRec.ownerId == null) {
      usageRec.ownerId = input.owner.id;
    }
    if (input.owner?.username && !usageRec.ownerName) {
      usageRec.ownerName = input.owner.username;
    }
    if (input.owner?.role && (!usageRec.ownerRole || usageRec.ownerRole === 'admin')) {
      usageRec.ownerRole = input.owner.role;
    }
    if (!usageRec.lastServerId) {
      usageRec.lastServerId = isZivpnMode ? 'zivpn-udp' : isCustomMode ? 'app-udp-custom' : 'hysteria-udp';
    }
    this.save(false);
    return { ...record };
  }

  listHysteriaConfigs(user: YbUser | null, roleOverride?: UserRole): HysteriaConfigRecord[] {
    const role: UserRole = user ? user.role : roleOverride || 'public';
    const vpsInfo = this.getUdpServerInfo();
    const normalize = (h: HysteriaConfigRecord): HysteriaConfigRecord => {
      const startPort = h.startPort || 6000;
      const endPort = h.endPort || 19999;
      const senderCounter = h.senderCounter || 1;
      const receiverCounter = h.receiverCounter || 1;
      const enableBinding = Boolean(h.enableBinding ?? false);
      const uname = h.username || 'yb-udp';
      const pwd = h.password || h.authPassword;
      const zivPort = h.protocolMode === 'zivpn' ? h.port : (vpsInfo.zivpnPort || 5667);
      const zivObfs = vpsInfo.zivpnObfs || 'zivpn';
      const range = h.portHopping || `${startPort}-${endPort}`;
      const expiresDate =
        h.expiresDate ||
        new Date(h.expiresAt || (h.createdAt ? h.createdAt * 1000 : Date.now()) + 4 * 86_400_000)
          .toISOString()
          .slice(0, 10);
      return {
        ...h,
        protocolMode: h.protocolMode || (h.version === 'v1' ? 'hysteria1' : 'hysteria2'),
        username: uname,
        password: pwd,
        expiresDate,
        udpIntervalSec: h.udpIntervalSec || 15,
        udpBufferKb: h.udpBufferKb || 256,
        udpMtu: h.udpMtu || 1400,
        enableBinding,
        startPort,
        endPort,
        senderCounter,
        receiverCounter,
        socksTunnelSummary:
          h.socksTunnelSummary ||
          [
            'UDP Request Type: Custom server',
            `Enable Binding: ${enableBinding ? 'ON' : 'OFF'}`,
            `Server IP: ${h.serverHost}`,
            `Server Port: ${h.port}`,
            `Username: ${uname}`,
            `Password: ${pwd}`,
            `Start Port (1-65535): ${startPort}`,
            `End Port (1-65535): ${endPort}`,
            `Sender Counter (1-255): ${senderCounter}`,
            `Receiver Counter (1-255): ${receiverCounter}`,
            `Expire: ${expiresDate}`,
          ].join('\n'),
        zivpnSummary: [
          '✅ TUNNEL ZIVPN CRÉÉ',
          '━━━━━━━━━━━━━━━━━━',
          `🔑 Mot de passe: ${pwd}`,
          `📅 Expire: ${expiresDate}`,
          `🌐 Serveur: ${h.serverHost}:${zivPort}`,
          `🔌 Ports UDP: ${range}`,
        ].join('\n'),
        zivpnUri:
          h.zivpnUri ||
          `zivpn://:${encodeURIComponent(pwd)}@${h.serverHost}:${zivPort}?obfs=${encodeURIComponent(zivObfs)}&mport=${encodeURIComponent(range)}&user=${encodeURIComponent(uname)}#${encodeURIComponent(h.name || uname)}`,
      };
    };
    if (role === 'admin') return this.data.hysteria_configs.map(normalize);
    if (!user) return [];
    return this.data.hysteria_configs.filter((h) => h.ownerId === user.id).map(normalize);
  }

  deleteHysteriaConfig(id: string, user: YbUser): boolean {
    const target = this.data.hysteria_configs.find((h) => h.id === id);
    if (!target) return false;
    if (user.role !== 'admin' && target.ownerId !== user.id) return false;
    this.data.hysteria_configs = this.data.hysteria_configs.filter((h) => h.id !== id);
    this.save(false);
    return true;
  }

  private pushRealtimeUpdate(): void {
    for (const [res, meta] of this.sseClients.entries()) {
      try {
        const overview = this.getOverviewForUser(meta.user);
        res.write(`event: supervision\ndata: ${JSON.stringify(overview)}\n\n`);
      } catch {
        this.sseClients.delete(res);
      }
    }
    this.onBroadcast?.({ type: 'supervision_update', ts: Date.now() }, null);
  }

  mountRoutes(
    app: Express,
    requireAuth: any,
    requireAdmin: any,
    getAuthUser: (req: Request) => YbUser,
    resolveAccountById?: (accountId: number, user: YbUser) => any,
    authenticateRequest?: (req: Request) => YbUser | null
  ): void {
    app.get('/api/supervision/stream', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      this.sseClients.set(res, { user });
      try {
        const initial = this.getOverviewForUser(user);
        res.write(`event: supervision\ndata: ${JSON.stringify(initial)}\n\n`);
      } catch {
        // ignore
      }

      const heartbeat = setInterval(() => {
        try {
          res.write(`: keepalive ${Date.now()}\n\n`);
        } catch {
          clearInterval(heartbeat);
          this.sseClients.delete(res);
        }
      }, 25_000);

      req.on('close', () => {
        clearInterval(heartbeat);
        this.sseClients.delete(res);
      });
    });

    app.get('/api/supervision/overview', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      res.json(this.getOverviewForUser(user));
    });

    app.get('/api/supervision/accounts', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const q = String(req.query.q || '').trim().toLowerCase();
      const filter = String(req.query.filter || 'all').trim().toLowerCase();
      let list = this.getAccountViewsForUser(user);
      if (filter === 'connected') list = list.filter((a) => a.status === 'CONNECTÉ');
      else if (filter === 'disconnected') list = list.filter((a) => a.status === 'DÉCONNECTÉ');
      else if (filter === 'unknown') list = list.filter((a) => a.status === 'ÉTAT INCONNU');
      else if (filter === 'blocked') list = list.filter((a) => a.blocked);
      if (q) {
        list = list.filter(
          (a) =>
            a.sshUsername.toLowerCase().includes(q) ||
            a.serverAddress.toLowerCase().includes(q) ||
            a.ownerName.toLowerCase().includes(q)
        );
      }
      res.json({ ok: true, accounts: list });
    });

    app.get('/api/supervision/accounts/:username', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const uname = String(req.params.username || '').trim();
      const acc = this.getAccountViewsForUser(user).find((a) => a.sshUsername === uname);
      if (!acc) {
        res.status(404).json({ detail: 'Compte introuvable ou accès refusé.' });
        return;
      }
      const events = this.data.connection_events.filter((e) => e.sshUsername === uname).slice(0, 60);
      res.json({ ok: true, account: acc, events });
    });

    app.post('/api/supervision/accounts/:username/block', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const uname = String(req.params.username || '').trim();
      const existing = this.data.account_usage[uname];
      if (!existing && user.role !== 'admin') {
        res.status(404).json({ detail: 'Compte introuvable.' });
        return;
      }
      if (existing && !this.canManageUsageAccount(user, existing)) {
        res.status(403).json({ detail: 'Permission refusée pour bloquer ce compte.' });
        return;
      }
      const reason = String(req.body?.reason || '').trim() || `Bloqué par ${user.username}`;
      const updated = this.blockAccount(uname, reason, user.username);
      res.json({ ok: true, usage: updated });
    });

    app.post('/api/supervision/accounts/:username/unblock', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const uname = String(req.params.username || '').trim();
      const existing = this.data.account_usage[uname];
      if (!existing) {
        res.status(404).json({ detail: 'Compte introuvable.' });
        return;
      }
      if (!this.canManageUsageAccount(user, existing)) {
        res.status(403).json({ detail: 'Permission refusée pour débloquer ce compte.' });
        return;
      }
      const updated = this.unblockAccount(uname, user.username);
      res.json({ ok: true, usage: updated });
    });

    app.post('/api/supervision/accounts/:username/limit', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const uname = String(req.params.username || '').trim();
      const existing = this.data.account_usage[uname];
      if (!existing && user.role !== 'admin') {
        res.status(404).json({ detail: 'Compte introuvable.' });
        return;
      }
      if (existing && !this.canManageUsageAccount(user, existing)) {
        res.status(403).json({ detail: 'Permission refusée pour modifier la limite de ce compte.' });
        return;
      }
      const mb = Number(req.body?.limitMb);
      const bytes = Number.isFinite(mb) ? Math.max(0, Math.round(mb * 1024 * 1024)) : Math.max(0, Number(req.body?.limitBytes || 0));
      const updated = this.setBandwidthLimit(uname, bytes, user.username);
      res.json({ ok: true, usage: updated });
    });

    app.get('/api/supervision/sessions', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const ov = this.getOverviewForUser(user);
      res.json({ ok: true, sessions: ov.sessions });
    });

    app.get('/api/supervision/events', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const ov = this.getOverviewForUser(user);
      res.json({ ok: true, events: ov.events });
    });

    app.get('/api/supervision/servers', requireAuth, (_req: Request, res: Response) => {
      this.recomputeServerCounters();
      res.json({ ok: true, servers: this.data.servers });
    });

    app.get('/api/supervision/agent-setup', requireAuth, requireAdmin, (req: Request, res: Response) => {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
      const baseUrl = `${proto}://${host}`;
      const httpIngestUrl = `${baseUrl}/api/supervision/ingest`;
      const bashHookSnippet = [
        '#!/usr/bin/env bash',
        '# Agent Linux SSH/VPS (à placer dans /usr/local/bin/yb-report.sh + cron/PAM)',
        `SECRET="${this.secret}"`,
        `INGEST_URL="${httpIngestUrl}"`,
        'SERVER_ID="${YB_SERVER_ID:-vps-custom-1}"',
        'USER_NAME="${PAM_USER:-$1}"',
        'EVENT_TYPE="${2:-heartbeat}" # connect | heartbeat | disconnect',
        'SESSION_ID="${3:-ssh_${USER_NAME}_$$}"',
        'RX_BYTES="${4:-0}"',
        'TX_BYTES="${5:-0}"',
        'TS=$(date +%s)',
        'SEQ=${TS}',
        'EVENT_ID="${SERVER_ID}-${USER_NAME}-${TS}-$$"',
        'CANON="${EVENT_ID}|${SEQ}|${TS}|${EVENT_TYPE}|${SERVER_ID}|${USER_NAME}|${SESSION_ID}|${RX_BYTES}|${TX_BYTES}"',
        'SIG=$(printf "%s" "$CANON" | openssl dgst -sha256 -hmac "$SECRET" | awk \'{print $NF}\')',
        'PKT="YB1|${CANON}|${SIG}|${PAM_RHOST:-}|linux|sshd"',
        'curl -sS -X POST "$INGEST_URL" -H "Content-Type: application/json" -d "{\\"packet\\":\\"$PKT\\"}"',
      ].join('\n');
      const vpsInstallerUrl = `${baseUrl}/api/udp/vps-installer.sh?secret=${encodeURIComponent(this.secret)}`;
      const vpsInstallerCmd = `curl -fsSL "${vpsInstallerUrl}" | sudo bash`;
      res.json({
        ok: true,
        receiver: this.getReceiverStatus(),
        secret: this.secret,
        httpIngestUrl,
        udpEndpoint: `${host.split(':')[0]}:${this.udpPort}`,
        canonicalFormat: 'eventId|seq|ts|type|serverId|sshUsername|sessionId|rxBytes|txBytes',
        bashHookSnippet,
        vpsInstallerUrl,
        vpsInstallerCmd,
        udpSettings: this.getUdpSettings(),
      });
    });

    // Authenticated telemetry ingestion endpoint (shares identical HMAC verification with UDP receiver)
    app.post('/api/supervision/ingest', (req: Request, res: Response) => {
      const srcIp = cleanIp(req.ip || req.socket.remoteAddress || '');
      let pkt: SignedSupervisionPacket | null = null;
      if (typeof req.body === 'string') {
        pkt = parseYb1Packet(req.body);
      } else if (req.body && typeof req.body.packet === 'string') {
        pkt = parseYb1Packet(req.body.packet);
      } else if (req.body && typeof req.body.raw === 'string') {
        pkt = parseYb1Packet(req.body.raw);
      } else if (req.body && typeof req.body === 'object') {
        pkt = req.body as SignedSupervisionPacket;
      }
      if (!pkt) {
        res.status(400).json({ ok: false, detail: 'Paquet de supervision invalide.' });
        return;
      }
      const result = this.ingestSignedPacket(pkt, srcIp, 'http');
      if (!result.ok) {
        res.status(result.error?.includes('Signature') || result.error?.includes('autorisée') ? 403 : 400).json({
          ok: false,
          detail: result.error,
        });
        return;
      }
      res.json({ ok: true, duplicate: Boolean(result.duplicate), blocked: Boolean(result.blocked) });
    });

    // === Cumulative Account Data Usage API ===
    app.get('/api/usage', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const data = this.getUsageListForUser(user);
      res.json({ ok: true, ...data });
    });

    app.get('/api/usage/export.csv', requireAuth, requireAdmin, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const csv = this.exportUsageCsv(user);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="consommation_comptes.csv"');
      res.send(csv);
    });

    app.get('/api/usage/:user', requireAuth, (req: Request, res: Response) => {
      const authUser = getAuthUser(req);
      const targetUser = String(req.params.user || '').trim();
      const detail = this.getUsageDetailForUser(authUser, targetUser);
      if (!detail) {
        res.status(404).json({ detail: 'Compte introuvable ou accès refusé.' });
        return;
      }
      res.json({ ok: true, ...detail });
    });

    app.post('/api/usage/:user/reset', requireAuth, requireAdmin, (req: Request, res: Response) => {
      const authUser = getAuthUser(req);
      const targetUser = String(req.params.user || '').trim();
      const existing = this.findUsageRecordByName(targetUser);
      if (!existing) {
        res.status(404).json({ detail: 'Compte introuvable.' });
        return;
      }
      const updated = this.resetAccountUsage(existing.sshUsername, authUser.username);
      res.json({ ok: true, usage: updated });
    });

    app.post('/api/usage/:user/quota', requireAuth, (req: Request, res: Response) => {
      const authUser = getAuthUser(req);
      if (authUser.role !== 'admin' && authUser.role !== 'adjoint') {
        res.status(403).json({ detail: 'Action réservée à l’administrateur et aux adjoints.' });
        return;
      }
      const targetUser = String(req.params.user || '').trim();
      const existing = this.findUsageRecordByName(targetUser);
      if (!existing && authUser.role !== 'admin') {
        res.status(404).json({ detail: 'Compte introuvable.' });
        return;
      }
      if (existing && !this.canManageUsageAccount(authUser, existing)) {
        res.status(403).json({ detail: 'Permission refusée pour modifier le quota de ce compte.' });
        return;
      }
      const targetName = existing?.sshUsername || targetUser;
      const b = req.body || {};
      const rawPeriod = String(b.period || b.quotaPeriod || 'total').toLowerCase();
      const period: QuotaPeriod = rawPeriod === 'daily' || rawPeriod === 'monthly' ? rawPeriod : 'total';
      let bytes = Number(b.bytes ?? b.quotaBytes ?? b.limitBytes);
      if (!Number.isFinite(bytes) && b.limitMb !== undefined) {
        bytes = Number(b.limitMb) * 1024 * 1024;
      }
      if (!Number.isFinite(bytes) || bytes < 0) {
        res.status(400).json({ detail: 'Valeur de quota invalide (octets >= 0 requis).' });
        return;
      }
      const updated = this.setBandwidthLimit(targetName, bytes, authUser.username, period);
      res.json({ ok: true, usage: updated });
    });

    app.post('/api/udp/settings', requireAuth, requireAdmin, async (req: Request, res: Response) => {
      try {
        const b = req.body || {};
        const updated = this.updateUdpSettings({
          publicHost: b.publicHost !== undefined ? String(b.publicHost) : undefined,
          udpCustomPort: b.udpCustomPort !== undefined ? Number(b.udpCustomPort) : undefined,
          zivpnPort: b.zivpnPort !== undefined ? Number(b.zivpnPort) : undefined,
          zivpnObfs: b.zivpnObfs !== undefined ? String(b.zivpnObfs) : undefined,
          portRange: b.portRange !== undefined ? String(b.portRange) : undefined,
        });
        if (updated.publicHost) {
          await this.resolvePublicHostIpv4(updated.publicHost);
        }
        const reqHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
        res.json({ ok: true, settings: updated, serverInfo: this.getUdpServerInfo(reqHost) });
      } catch (err: any) {
        res.status(400).json({ detail: err?.message || 'Paramètres UDP invalides.' });
      }
    });

    app.get('/api/udp/resolve-ip', requireAuth, async (req: Request, res: Response) => {
      const raw = String(req.query.host || '').trim();
      const target = raw || this.getUdpServerInfo().host;
      const ipv4 = await this.resolvePublicHostIpv4(target);
      res.json({ ok: Boolean(ipv4), host: target, ipv4 });
    });

    const verifySecretQueryOrHeader = (req: Request): boolean => {
      const candidate = String(req.headers['x-yb-secret'] || req.query.secret || '').trim();
      if (!candidate || candidate.length !== this.secret.length) return false;
      try {
        return crypto.timingSafeEqual(Buffer.from(candidate, 'utf8'), Buffer.from(this.secret, 'utf8'));
      } catch {
        return false;
      }
    };

    app.get('/api/udp/vps-sync', (req: Request, res: Response) => {
      if (!verifySecretQueryOrHeader(req)) {
        res.status(403).json({ ok: false, detail: 'Secret de synchronisation VPS invalide.' });
        return;
      }
      const nowMs = Date.now();
      const activeConfigs = this.data.hysteria_configs.filter((h) => !h.expiresAt || h.expiresAt > nowMs);
      const udpCustomUsers: Array<{ username: string; password: string; blocked: boolean; mode: string }> = [];
      const zivpnPasswordsSet = new Set<string>();
      for (const h of activeConfigs) {
        const uname = String(h.username || '').trim();
        const pwd = String(h.password || h.authPassword || '').trim();
        const blk = uname ? this.isAccountBlocked(uname).blocked : false;
        if (uname && pwd) {
          udpCustomUsers.push({ username: uname, password: pwd, blocked: blk, mode: h.protocolMode || 'udp_custom' });
        }
        if (!blk && pwd) {
          zivpnPasswordsSet.add(pwd);
        }
      }
      const vps = this.getUdpSettings();
      res.json({
        ok: true,
        udpCustomPort: vps.udpCustomPort,
        zivpnPort: vps.zivpnPort,
        zivpnObfs: vps.zivpnObfs,
        portRange: vps.portRange,
        udpCustomUsers,
        zivpnPasswords: Array.from(zivpnPasswordsSet),
      });
    });

    app.get('/api/udp/vps-installer.sh', (req: Request, res: Response) => {
      let authorized = verifySecretQueryOrHeader(req);
      if (!authorized && authenticateRequest) {
        try {
          const authU = authenticateRequest(req);
          if (authU && authU.role === 'admin') authorized = true;
        } catch {
          authorized = false;
        }
      }
      if (!authorized) {
        try {
          const u = getAuthUser(req);
          if (u && u.role === 'admin') authorized = true;
        } catch {
          authorized = false;
        }
      }
      if (!authorized) {
        res.status(403).type('text/plain').send('# Accès refusé : connectez-vous en Admin ou fournissez ?secret=...\n');
        return;
      }
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
      const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
      const panelUrl = String(process.env.APP_URL || `${proto}://${host}`).replace(/\/+$/, '');
      const vps = this.getUdpSettings();
      const [rangeStartStr, rangeEndStr] = vps.portRange.split('-');
      const rangeStart = Number(rangeStartStr) || 6000;
      const rangeEnd = Number(rangeEndStr) || 19999;

      const script = [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        '# ==========================================================',
        '# YoungBoy VPN - Installeur VPS UDP Custom + ZIVPN + Telemetry',
        '# Compatible Ubuntu 20.04/22.04/24.04 & Debian 11/12 (amd64/arm64)',
        '# ==========================================================',
        '',
        'if [ "$(id -u)" -ne 0 ]; then',
        '  echo "[!] Exécutez ce script en root (sudo bash)"',
        '  exit 1',
        'fi',
        '',
        `PANEL_URL="${panelUrl}"`,
        `YB_SECRET="${this.secret}"`,
        `UDP_CUSTOM_PORT="${vps.udpCustomPort}"`,
        `ZIVPN_PORT="${vps.zivpnPort}"`,
        `ZIVPN_OBFS="${vps.zivpnObfs}"`,
        `PORT_RANGE_START="${rangeStart}"`,
        `PORT_RANGE_END="${rangeEnd}"`,
        'SERVER_ID="${YB_SERVER_ID:-vps-udp-$(hostname -s)}"',
        'YB_NAT_MODE="${YB_NAT_MODE:-zivpn}"  # "zivpn" (défaut: 6000-19999->5667) ou "udp_request" (6000-19999->UDP_CUSTOM_PORT)',
        '',
        'echo "[1/5] Installation des dépendances système..."',
        'export DEBIAN_FRONTEND=noninteractive',
        'apt-get update -y -qq',
        'apt-get install -y -qq curl wget openssl iptables python3 ca-certificates >/dev/null',
        '',
        'ARCH=$(uname -m)',
        'if [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then',
        '  ZIVPN_BIN_URL="https://github.com/zahidbd2/udp-zivpn/releases/latest/download/udp-zivpn-linux-arm64"',
        'else',
        '  ZIVPN_BIN_URL="https://github.com/zahidbd2/udp-zivpn/releases/latest/download/udp-zivpn-linux-amd64"',
        'fi',
        '',
        'echo "[2/5] Installation du serveur ZIVPN (port ${ZIVPN_PORT})..."',
        'mkdir -p /etc/zivpn /etc/yb-udp',
        'if curl -fsSL -L "$ZIVPN_BIN_URL" -o /usr/local/bin/zivpn; then',
        '  chmod +x /usr/local/bin/zivpn',
        '  if [ ! -f /etc/zivpn/zivpn.key ] || [ ! -f /etc/zivpn/zivpn.crt ]; then',
        '    openssl req -new -newkey rsa:2048 -days 3650 -nodes -x509 -subj "/CN=zivpn.youngboy.local" -keyout /etc/zivpn/zivpn.key -out /etc/zivpn/zivpn.crt >/dev/null 2>&1',
        '  fi',
        '  cat > /etc/zivpn/config.json <<EOF',
        '{',
        '  "listen": ":${ZIVPN_PORT}",',
        '  "cert": "/etc/zivpn/zivpn.crt",',
        '  "key": "/etc/zivpn/zivpn.key",',
        '  "obfs": "${ZIVPN_OBFS}",',
        '  "auth": {',
        '    "mode": "passwords",',
        '    "config": ["youngboy"]',
        '  }',
        '}',
        'EOF',
        '  cat > /etc/systemd/system/zivpn.service <<EOF',
        '[Unit]',
        'Description=YoungBoy ZIVPN UDP Server',
        'After=network.target',
        '',
        '[Service]',
        'Type=simple',
        'User=root',
        'ExecStart=/usr/local/bin/zivpn server -c /etc/zivpn/config.json',
        'Restart=always',
        'RestartSec=3',
        '',
        '[Install]',
        'WantedBy=multi-user.target',
        'EOF',
        'else',
        '  echo "[!] Téléchargement udp-zivpn indisponible, seul le daemon UDP Custom sera installé."',
        'fi',
        '',
        'echo "[3/5] Installation du serveur YoungBoy UDP Custom + DNS Forwarder + Sync + Télémétrie temps réel..."',
        'cat > /usr/local/bin/yb-udp-server.py <<\'PYEOF\'',
        '#!/usr/bin/env python3',
        'import hashlib, hmac, json, os, socket, subprocess, sys, threading, time, urllib.request',
        '',
        'PANEL_URL = os.environ["PANEL_URL"].rstrip("/")',
        'SECRET = os.environ["YB_SECRET"]',
        'UDP_PORT = int(os.environ.get("UDP_CUSTOM_PORT", "36712"))',
        'ZIVPN_PORT = int(os.environ.get("ZIVPN_PORT", "5667"))',
        'ZIVPN_OBFS = os.environ.get("ZIVPN_OBFS", "zivpn")',
        'SERVER_ID = os.environ.get("SERVER_ID", "vps-udp-1")',
        '',
        'users_lock = threading.Lock()',
        'active_users = {}',
        'last_zivpn_pwds = None',
        'sessions_lock = threading.Lock()',
        'peer_sessions = {}',
        'seq_counter = int(time.time())',
        '',
        'def sign_yb1(event_id, seq, ts, ev_type, server_id, ssh_user, session_id, rx_b, tx_b):',
        '    canon = f"{event_id}|{seq}|{ts}|{ev_type}|{server_id}|{ssh_user}|{session_id}|{rx_b}|{tx_b}"',
        '    return hmac.new(SECRET.encode("utf-8"), canon.encode("utf-8"), hashlib.sha256).hexdigest()',
        '',
        'def post_heartbeat(ssh_user, session_id, remote_ip, rx_total, tx_total, dl_mbps, ul_mbps, ev_type="heartbeat"):',
        '    global seq_counter',
        '    seq_counter += 1',
        '    ts = int(time.time())',
        '    ev_id = f"{SERVER_ID}-{ssh_user}-{ts}-{seq_counter}"',
        '    sig = sign_yb1(ev_id, seq_counter, ts, ev_type, SERVER_ID, ssh_user, session_id, rx_total, tx_total)',
        '    pkt = f"YB1|eventId={ev_id}|seq={seq_counter}|ts={ts}|type={ev_type}|serverId={SERVER_ID}|sshUsername={ssh_user}|sessionId={session_id}|rxBytes={rx_total}|txBytes={tx_total}|dl={dl_mbps}|ul={ul_mbps}|remoteIp={remote_ip}|platform=vps|engine=udp_custom|signature={sig}"',
        '    body = json.dumps({"packet": pkt}).encode("utf-8")',
        '    req = urllib.request.Request(f"{PANEL_URL}/api/vpn/heartbeat", data=body, headers={"Content-Type": "application/json"}, method="POST")',
        '    try:',
        '        with urllib.request.urlopen(req, timeout=5) as resp:',
        '            resp.read()',
        '    except Exception:',
        '        pass',
        '',
        'def sync_loop():',
        '    global last_zivpn_pwds',
        '    while True:',
        '        try:',
        '            req = urllib.request.Request(f"{PANEL_URL}/api/udp/vps-sync", headers={"x-yb-secret": SECRET})',
        '            with urllib.request.urlopen(req, timeout=8) as resp:',
        '                data = json.loads(resp.read().decode("utf-8"))',
        '            if data.get("ok"):',
        '                nxt = {}',
        '                for u in data.get("udpCustomUsers", []):',
        '                    if not u.get("blocked") and u.get("username") and u.get("password"):',
        '                        nxt[u["username"]] = u["password"]',
        '                with users_lock:',
        '                    active_users.clear()',
        '                    active_users.update(nxt)',
        '                pwds = sorted(set(data.get("zivpnPasswords") or ["youngboy"]))',
        '                if pwds != last_zivpn_pwds and os.path.exists("/etc/zivpn/config.json"):',
        '                    last_zivpn_pwds = pwds',
        '                    cfg = {"listen": f":{ZIVPN_PORT}", "cert": "/etc/zivpn/zivpn.crt", "key": "/etc/zivpn/zivpn.key", "obfs": ZIVPN_OBFS, "auth": {"mode": "passwords", "config": pwds}}',
        '                    with open("/etc/zivpn/config.json", "w", encoding="utf-8") as f:',
        '                        json.dump(cfg, f, indent=2)',
        '                    subprocess.run(["systemctl", "restart", "zivpn"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)',
        '        except Exception:',
        '            pass',
        '        time.sleep(10)',
        '',
        'def telemetry_loop():',
        '    while True:',
        '        time.sleep(5)',
        '        now = time.time()',
        '        to_send = []',
        '        stale = []',
        '        with sessions_lock:',
        '            for peer, st in list(peer_sessions.items()):',
        '                if now - st["last_seen"] > 120:',
        '                    stale.append((peer, st))',
        '                    del peer_sessions[peer]',
        '                else:',
        '                    dt = max(1.0, now - st["last_report"])',
        '                    drx = max(0, st["rx"] - st["last_rx"])',
        '                    dtx = max(0, st["tx"] - st["last_tx"])',
        '                    dl = round((drx * 8) / dt / 1_000_000, 2)',
        '                    ul = round((dtx * 8) / dt / 1_000_000, 2)',
        '                    st["last_rx"] = st["rx"]',
        '                    st["last_tx"] = st["tx"]',
        '                    st["last_report"] = now',
        '                    to_send.append((st["user"], st["sid"], peer[0], st["rx"], st["tx"], dl, ul, "heartbeat"))',
        '        for item in to_send:',
        '            post_heartbeat(*item)',
        '        for peer, st in stale:',
        '            post_heartbeat(st["user"], st["sid"], peer[0], st["rx"], st["tx"], 0, 0, "disconnect")',
        '',
        'def forward_dns(sock, client_addr, dst_host, payload):',
        '    target = dst_host if dst_host in ("1.1.1.1", "8.8.8.8", "9.9.9.9") else "1.1.1.1"',
        '    ds = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)',
        '    ds.settimeout(2.2)',
        '    try:',
        '        ds.sendto(payload, (target, 53))',
        '        resp, _ = ds.recvfrom(4096)',
        '        sock.sendto(resp, client_addr)',
        '        with sessions_lock:',
        '            st = peer_sessions.get(client_addr)',
        '            if st:',
        '                st["tx"] += len(resp)',
        '    except Exception:',
        '        pass',
        '    finally:',
        '        ds.close()',
        '',
        'def match_auth(data):',
        '    txt = ""',
        '    try:',
        '        txt = data.decode("utf-8", errors="ignore").strip()',
        '    except Exception:',
        '        pass',
        '    with users_lock:',
        '        snap = dict(active_users)',
        '    if txt.startswith("AUTH|") or txt.startswith("YBUDPv1|"):',
        '        parts = txt.split("|")',
        '        if len(parts) >= 3:',
        '            u, p = parts[1].strip(), parts[2].strip()',
        '            if snap.get(u) == p:',
        '                return u',
        '    if ":" in txt and len(txt) < 120:',
        '        u, p = txt.split(":", 1)',
        '        if snap.get(u.strip()) == p.strip():',
        '            return u.strip()',
        '    for u, p in snap.items():',
        '        if u.encode("utf-8") in data and p.encode("utf-8") in data:',
        '            return u',
        '    return None',
        '',
        'def main():',
        '    threading.Thread(target=sync_loop, daemon=True).start()',
        '    threading.Thread(target=telemetry_loop, daemon=True).start()',
        '    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)',
        '    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)',
        '    sock.bind(("0.0.0.0", UDP_PORT))',
        '    print(f"[YoungBoy VPS UDP] Listening on 0.0.0.0:{UDP_PORT}", flush=True)',
        '    while True:',
        '        data, addr = sock.recvfrom(65535)',
        '        now = time.time()',
        '        if data.startswith(b"YBFWD|"):',
        '            p1 = data.find(b"|", 6)',
        '            p2 = data.find(b"|", p1 + 1) if p1 > 0 else -1',
        '            if p1 > 0 and p2 > p1:',
        '                dst_host = data[6:p1].decode("utf-8", errors="ignore").strip()',
        '                try:',
        '                    dst_port = int(data[p1+1:p2].decode("utf-8", errors="ignore").strip() or "53")',
        '                except Exception:',
        '                    dst_port = 53',
        '                payload = data[p2+1:]',
        '                with sessions_lock:',
        '                    st = peer_sessions.get(addr)',
        '                    if st:',
        '                        st["rx"] += len(data)',
        '                        st["last_seen"] = now',
        '                if dst_port == 53 and 12 <= len(payload) <= 2048:',
        '                    threading.Thread(target=forward_dns, args=(sock, addr, dst_host, payload), daemon=True).start()',
        '            continue',
        '        matched_user = match_auth(data)',
        '        with sessions_lock:',
        '            st = peer_sessions.get(addr)',
        '            if matched_user:',
        '                if not st:',
        '                    st = {"user": matched_user, "sid": f"vps-{addr[0]}-{addr[1]}", "rx": 0, "tx": 0, "last_rx": 0, "last_tx": 0, "last_report": now, "last_seen": now}',
        '                    peer_sessions[addr] = st',
        '                st["rx"] += len(data)',
        '                st["last_seen"] = now',
        '                if data.startswith(b"YBUDPv1|"):',
        '                    reply = f"YBUDPv1|OK|{matched_user}|1400".encode("utf-8")',
        '                elif data.startswith(b"AUTH|"):',
        '                    reply = f"AUTH|OK|{matched_user}".encode("utf-8")',
        '                else:',
        '                    reply = b"OK"',
        '                sock.sendto(reply, addr)',
        '                st["tx"] += len(reply)',
        '            elif st:',
        '                st["rx"] += len(data)',
        '                st["last_seen"] = now',
        '                if data.startswith(b"YBKEEP|"):',
        '                    ack = b"YBKEEP|ACK"',
        '                    sock.sendto(ack, addr)',
        '                    st["tx"] += len(ack)',
        'if __name__ == "__main__":',
        '    main()',
        'PYEOF',
        'chmod +x /usr/local/bin/yb-udp-server.py',
        '',
        'cat > /etc/systemd/system/yb-udp-custom.service <<EOF',
        '[Unit]',
        'Description=YoungBoy UDP Custom & Telemetry Server',
        'After=network.target',
        '',
        '[Service]',
        'Type=simple',
        'User=root',
        'Environment=PANEL_URL=${PANEL_URL}',
        'Environment=YB_SECRET=${YB_SECRET}',
        'Environment=UDP_CUSTOM_PORT=${UDP_CUSTOM_PORT}',
        'Environment=ZIVPN_PORT=${ZIVPN_PORT}',
        'Environment=ZIVPN_OBFS=${ZIVPN_OBFS}',
        'Environment=SERVER_ID=${SERVER_ID}',
        'ExecStart=/usr/bin/python3 /usr/local/bin/yb-udp-server.py',
        'Restart=always',
        'RestartSec=3',
        '',
        '[Install]',
        'WantedBy=multi-user.target',
        'EOF',
        '',
        'NAT_TARGET_PORT="${ZIVPN_PORT}"',
        'if [ "${YB_NAT_MODE}" = "udp_request" ]; then',
        '  NAT_TARGET_PORT="${UDP_CUSTOM_PORT}"',
        'fi',
        'echo "[4/5] Ouverture des ports pare-feu & redirection NAT ${PORT_RANGE_START}:${PORT_RANGE_END} -> ${NAT_TARGET_PORT} (mode=${YB_NAT_MODE})..."',
        'IFACE=$(ip -4 route ls | awk \'/default/ {print $5; exit}\')',
        'if [ -n "$IFACE" ]; then',
        '  iptables -t nat -C PREROUTING -i "$IFACE" -p udp --dport "${PORT_RANGE_START}:${PORT_RANGE_END}" -j REDIRECT --to-ports "${NAT_TARGET_PORT}" 2>/dev/null || \\',
        '    iptables -t nat -A PREROUTING -i "$IFACE" -p udp --dport "${PORT_RANGE_START}:${PORT_RANGE_END}" -j REDIRECT --to-ports "${NAT_TARGET_PORT}"',
        'fi',
        'if command -v ufw >/dev/null 2>&1; then',
        '  ufw allow "${ZIVPN_PORT}/udp" >/dev/null 2>&1 || true',
        '  ufw allow "${UDP_CUSTOM_PORT}/udp" >/dev/null 2>&1 || true',
        '  ufw allow "${PORT_RANGE_START}:${PORT_RANGE_END}/udp" >/dev/null 2>&1 || true',
        'fi',
        '',
        'echo "[5/5] Démarrage des services..."',
        'systemctl daemon-reload',
        'systemctl enable yb-udp-custom.service >/dev/null 2>&1 || true',
        'systemctl restart yb-udp-custom.service',
        'if [ -f /etc/systemd/system/zivpn.service ]; then',
        '  systemctl enable zivpn.service >/dev/null 2>&1 || true',
        '  systemctl restart zivpn.service || true',
        'fi',
        '',
        'VPS_IP=$(curl -4 -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk \'{print $1}\')',
        'echo "=========================================================="',
        'echo " INSTALLATION TERMINÉE AVEC SUCCÈS !"',
        'echo " IP Publique VPS  : ${VPS_IP}"',
        'echo " Port ZIVPN UDP   : ${ZIVPN_PORT} (plage ${PORT_RANGE_START}-${PORT_RANGE_END}, obfs=${ZIVPN_OBFS})"',
        'echo " Port UDP Custom  : ${UDP_CUSTOM_PORT} (YoungBoy YBUDPv1 ; pour SocksIP app externe, installez SocksIP-udpServer sur votre VPS)"',
        'echo " Étape suivante   : Enregistrez ${VPS_IP} dans le panel -> Étape 1 (Serveur UDP)"',
        'echo "=========================================================="',
      ].join('\n');

      res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="youngboy-vps-installer.sh"');
      res.send(script);
    });

    // UDP App Server & Générateur d'utilisateurs UDP (séparé des comptes SSH Danael)
    app.get('/api/hysteria/server-info', requireAuth, (req: Request, res: Response) => {
      const reqHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
      res.json({ ok: true, serverInfo: this.getUdpServerInfo(reqHost) });
    });

    app.get('/api/hysteria', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const reqHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
      res.json({
        ok: true,
        serverInfo: this.getUdpServerInfo(reqHost),
        configs: this.listHysteriaConfigs(user),
      });
    });

    app.post('/api/hysteria', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      try {
        const b = req.body || {};
        const reqHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
        const serverInfo = this.getUdpServerInfo(reqHost);
        const serverHost = String(b.serverHost || b.server_host || serverInfo.host || '').trim();
        const username = String(b.username || b.sshUsername || '').trim();
        const password = String(b.password || b.authPassword || b.auth_password || '').trim();
        const rawProtocolMode = String(
          b.protocolMode || b.protocol_mode || (b.version === 'zivpn' ? 'zivpn' : b.version === 'v1' ? 'hysteria1' : b.version === 'v2' ? 'hysteria2' : 'udp_custom')
        ).toLowerCase() as UdpProtocolMode;
        const defaultPortForMode = rawProtocolMode === 'zivpn' ? serverInfo.zivpnPort : serverInfo.udpPort;
        const rec = this.generateHysteriaConfig({
          name: b.name || undefined,
          version: b.version === 'v1' || rawProtocolMode === 'zivpn' ? 'v1' : 'v2',
          protocolMode: rawProtocolMode,
          serverHost,
          port: b.port || defaultPortForMode,
          sshPort: b.sshPort || 80,
          portHopping: b.portHopping || b.port_hopping,
          username,
          authPassword: password,
          password,
          obfsType: b.obfsType || b.obfs_type,
          obfsPassword: b.obfsPassword || b.obfs_password,
          sni: b.sni,
          insecure: b.insecure,
          upMbps: b.upMbps || b.up_mbps,
          downMbps: b.downMbps || b.down_mbps,
          alpn: b.alpn,
          udpIntervalSec: b.udpIntervalSec || b.intervalSec,
          udpBufferKb: b.udpBufferKb || b.bufferKb,
          udpMtu: b.udpMtu || b.mtu,
          badVpnPort: b.badVpnPort,
          dnsUdpForward: b.dnsUdpForward,
          enableBinding: b.enableBinding ?? b.enable_binding,
          startPort: b.startPort ?? b.start_port,
          endPort: b.endPort ?? b.end_port,
          senderCounter: b.senderCounter ?? b.sender_counter,
          receiverCounter: b.receiverCounter ?? b.receiver_counter,
          expiresDays: b.expiresDays ?? b.expires_days,
          expiresDate: b.expiresDate ?? b.expires_date,
          owner: { id: user.id, username: user.username, role: user.role },
        });
        res.json({ ok: true, config: rec, serverInfo });
      } catch (err: any) {
        res.status(400).json({ detail: err?.message || 'Erreur génération configuration UDP' });
      }
    });

    app.delete('/api/hysteria/:id', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const ok = this.deleteHysteriaConfig(String(req.params.id || ''), user);
      if (!ok) {
        res.status(404).json({ detail: 'Configuration Hysteria introuvable ou accès refusé.' });
        return;
      }
      res.json({ ok: true });
    });

    app.get('/api/hysteria/:id/download', requireAuth, (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const list = this.listHysteriaConfigs(user);
      const item = list.find((h) => h.id === String(req.params.id || ''));
      if (!item) {
        res.status(404).json({ detail: 'Configuration introuvable.' });
        return;
      }
      const safeName = item.name.replace(/[^\w-]/g, '_') || `udp_${item.id}`;
      const fmt = String(req.query.format || '').toLowerCase();
      const ext = fmt === 'ziv' || fmt === 'zivpn' || item.protocolMode === 'zivpn' ? 'ziv' : 'json';
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.${ext}"`);
      res.send(item.clientJson);
    });
  }
}
