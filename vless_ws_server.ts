import crypto from 'node:crypto';
import dgram from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH_RE = /^\/[a-zA-Z0-9._\-/]{1,64}$/;
const HOST_RE = /^[a-zA-Z0-9._\-:[\]]{1,253}$/;
const RESERVED_PREFIXES = ['/api', '/static', '/assets', '/ws/logs', '/firebase-applet-config.json', '/healthz', '/favicon'];

const FIREBASE_REMOTE_CONFIG_IPS = [
  '172.217.114.4',
  '172.217.113.4',
  '172.217.112.4',
  '172.217.119.4',
  '172.217.116.4',
  '172.217.117.4',
  '172.217.118.4',
  '172.217.115.4',
];

export type TunnelAppFormat = 'npvs' | 'dark' | 'both';

export interface VlessWsAccount {
  id: string;
  label: string;
  uuid: string;
  wsPath: string;
  clientPublicKey?: string;
  appFormat?: TunnelAppFormat;
  quotaBytes?: number | null;
  maxDevices?: number | null;
  enabled: boolean;
  expiresAt: string | null;
  createdAt: string;
  bytesUp: number;
  bytesDown: number;
  connections: number;
  lastSeenAt: string | null;
}

export interface VlessWsAccountView extends VlessWsAccount {
  activeDevices: number;
}

export interface VlessWsPreset {
  remarks: string;
  address: string;
  port: number;
  sni: string;
  wsHost: string;
  wsPath: string;
  uuid: string;
  allowInsecure: boolean;
}

interface VlessWsStoredState {
  accounts: VlessWsAccount[];
  preset: VlessWsPreset;
}

function normalizeWsPath(raw: unknown): string {
  let p = String(raw ?? '/ybws').trim();
  if (!p) p = '/ybws';
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/{2,}/g, '/');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  if (!PATH_RE.test(p)) {
    throw new Error('Chemin WebSocket invalide (ex: /ybws ou /revendeur12).');
  }
  const lower = p.toLowerCase();
  if (RESERVED_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`))) {
    throw new Error(`Chemin WebSocket réservé : ${p}`);
  }
  return p;
}

function normalizeHost(raw: unknown, fieldLabel: string): string {
  const h = String(raw ?? '').trim().replace(/^https?:\/\//i, '').split('/')[0].trim();
  if (!h || !HOST_RE.test(h)) {
    throw new Error(`${fieldLabel} invalide.`);
  }
  return h;
}

function normalizeUuid(raw: unknown): string {
  const u = String(raw ?? '').trim().toLowerCase();
  if (!u) return crypto.randomUUID();
  if (!UUID_RE.test(u)) {
    throw new Error('UUID invalide (format 8-4-4-4-12 attendu).');
  }
  return u;
}

function uuidToBuffer(uuid: string): Buffer {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex');
}

function isBlockedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80') || normalized.startsWith('ff')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isBlockedIp(normalized.slice(7));
    }
    return false;
  }
  return true;
}

const DNS_CACHE_TTL_MS = 60_000;
const DNS_CACHE_MAX_ENTRIES = 2000;
const dnsCache = new Map<string, { ip: string; expiresAt: number }>();

async function resolveSafeTarget(host: string): Promise<string> {
  const trimmed = host.trim().toLowerCase();
  if (!trimmed || trimmed === 'localhost' || trimmed.endsWith('.local') || trimmed.endsWith('.internal')) {
    throw new Error('Destination interne bloquée.');
  }
  if (net.isIP(trimmed)) {
    if (isBlockedIp(trimmed)) throw new Error('Adresse IP privée/interne bloquée.');
    return trimmed;
  }
  const now = Date.now();
  const cached = dnsCache.get(trimmed);
  if (cached && cached.expiresAt > now) {
    if (isBlockedIp(cached.ip)) {
      dnsCache.delete(trimmed);
      throw new Error('Destination résolue vers une IP privée/interne bloquée.');
    }
    return cached.ip;
  }
  const results = await dns.promises.lookup(trimmed, { all: true, verbatim: true });
  if (!results.length) throw new Error('Résolution DNS impossible.');
  for (const r of results) {
    if (isBlockedIp(r.address)) {
      throw new Error('Destination résolue vers une IP privée/interne bloquée.');
    }
  }
  const v4 = results.find((r) => r.family === 4);
  const chosen = (v4 || results[0]).address;
  if (dnsCache.size >= DNS_CACHE_MAX_ENTRIES) {
    const oldestKey = dnsCache.keys().next().value;
    if (oldestKey !== undefined) dnsCache.delete(oldestKey);
  }
  dnsCache.set(trimmed, { ip: chosen, expiresAt: now + DNS_CACHE_TTL_MS });
  return chosen;
}

export function buildVlessClientJson(opts: VlessWsPreset): Record<string, unknown> {
  const address = normalizeHost(opts.address, 'Adresse serveur');
  const wsHost = normalizeHost(opts.wsHost, 'Host WebSocket');
  const sni = normalizeHost(opts.sni || wsHost, 'SNI');
  const wsPath = normalizeWsPath(opts.wsPath);
  const uuid = normalizeUuid(opts.uuid);
  const port = Math.max(1, Math.min(65535, Math.trunc(Number(opts.port) || 443)));
  const remarks = String(opts.remarks || 'YoungBoy_VLESS').trim().slice(0, 64) || 'YoungBoy_VLESS';
  const allowInsecure = Boolean(opts.allowInsecure);

  return {
    remarks,
    log: {
      loglevel: 'warning',
    },
    dns: {
      hosts: {
        'firebaseremoteconfig.googleapis.com': FIREBASE_REMOTE_CONFIG_IPS,
      },
      servers: ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
      queryStrategy: 'UseIPv4',
      tag: 'dns-module',
    },
    inbounds: [
      {
        listen: '127.0.0.1',
        port: 10808,
        protocol: 'socks',
        settings: {
          auth: 'noauth',
          udp: true,
          userLevel: 8,
        },
        sniffing: {
          destOverride: ['http', 'tls', 'quic'],
          enabled: true,
          routeOnly: false,
        },
        tag: 'socks',
      },
      {
        listen: '127.0.0.1',
        port: 10809,
        protocol: 'http',
        settings: {
          userLevel: 8,
        },
        sniffing: {
          destOverride: ['http', 'tls', 'quic'],
          enabled: true,
          routeOnly: false,
        },
        tag: 'http',
      },
    ],
    outbounds: [
      {
        tag: 'proxy',
        protocol: 'vless',
        settings: {
          vnext: [
            {
              address,
              port,
              users: [
                {
                  id: uuid,
                  encryption: 'none',
                  flow: '',
                  level: 8,
                },
              ],
            },
          ],
        },
        streamSettings: {
          network: 'ws',
          security: 'tls',
          tlsSettings: {
            serverName: sni,
            allowInsecure,
            show: false,
          },
          wsSettings: {
            host: wsHost,
            path: wsPath,
            headers: {
              Host: wsHost,
            },
          },
        },
      },
      {
        tag: 'direct',
        protocol: 'freedom',
        settings: {},
      },
      {
        tag: 'block',
        protocol: 'blackhole',
        settings: {},
      },
    ],
    routing: {
      domainStrategy: 'AsIs',
      rules: [
        {
          type: 'field',
          ip: [
            '127.0.0.0/8',
            '10.0.0.0/8',
            '172.16.0.0/12',
            '192.168.0.0/16',
            '169.254.0.0/16',
            '::1/128',
            'fc00::/7',
            'fe80::/10',
          ],
          outboundTag: 'direct',
        },
        {
          type: 'field',
          port: '53',
          outboundTag: 'proxy',
        },
        {
          type: 'field',
          inboundTag: ['dns-module'],
          outboundTag: 'proxy',
        },
      ],
    },
  };
}

export function buildNpvsVlessConfig(
  opts: VlessWsPreset,
  meta?: {
    clientPublicKey?: string;
    expiresAt?: string | null;
    quotaBytes?: number | null;
    maxDevices?: number | null;
  }
): string {
  void meta;
  const address = normalizeHost(opts.address, 'Adresse serveur');
  const port = Math.max(1, Math.min(65535, Math.trunc(Number(opts.port) || 443)));
  const remarks = String(opts.remarks || 'YoungBoy_VLESS').trim().slice(0, 64) || 'YoungBoy_VLESS';
  const cfg = buildVlessClientJson(opts);
  const b64 = (value: string) => `npvs1:${Buffer.from(value, 'utf8').toString('base64')}`;

  return (
    'NPVO1\n' +
    JSON.stringify({
      configs: [
        {
          name: remarks,
          address: `${address}:${port}`,
          v2rayProfile: {
            addedTime: Date.now(),
            remarks: b64(remarks),
            server: b64(address),
            serverPort: b64(String(port)),
            v2rayJson: b64(JSON.stringify(cfg)),
          },
        },
      ],
    })
  );
}

export function buildDarkTunnelVlessConfig(
  opts: VlessWsPreset,
  meta?: {
    clientPublicKey?: string;
    expiresAt?: string | null;
    quotaBytes?: number | null;
    maxDevices?: number | null;
  }
): string {
  const address = normalizeHost(opts.address, 'Adresse serveur');
  const wsHost = normalizeHost(opts.wsHost, 'Host WebSocket');
  const sni = normalizeHost(opts.sni || wsHost, 'SNI');
  const wsPath = normalizeWsPath(opts.wsPath);
  const uuid = normalizeUuid(opts.uuid);
  const port = Math.max(1, Math.min(65535, Math.trunc(Number(opts.port) || 443)));
  const remarks = String(opts.remarks || 'YoungBoy_VLESS').trim().slice(0, 64) || 'YoungBoy_VLESS';

  const obj = {
    type: 'VLESS',
    name: remarks,
    vlessTunnelConfig: {
      vlessConfig: {
        host: address,
        port,
        uuid,
        encryption: 'none',
        network: 'ws',
        security: 'tls',
        sni,
        allowInsecure: Boolean(opts.allowInsecure),
        wsPath,
        wsHost,
      },
      dnsConfig: {
        servers: ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
        queryStrategy: 'UseIPv4',
      },
      meta: {
        expiresAt: meta?.expiresAt || null,
        quotaBytes: meta?.quotaBytes ?? null,
        maxDevices: meta?.maxDevices ?? null,
      },
    },
  };
  return 'darktunnel://' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
}

export function buildVlessUri(opts: VlessWsPreset): string {
  const address = normalizeHost(opts.address, 'Adresse serveur');
  const wsHost = normalizeHost(opts.wsHost, 'Host WebSocket');
  const sni = normalizeHost(opts.sni || wsHost, 'SNI');
  const wsPath = normalizeWsPath(opts.wsPath);
  const uuid = normalizeUuid(opts.uuid);
  const port = Math.max(1, Math.min(65535, Math.trunc(Number(opts.port) || 443)));
  const remarks = String(opts.remarks || 'YoungBoy_VLESS').trim().slice(0, 64) || 'YoungBoy_VLESS';
  const params = new URLSearchParams({
    encryption: 'none',
    security: 'tls',
    sni,
    allowInsecure: opts.allowInsecure ? '1' : '0',
    type: 'ws',
    host: wsHost,
    path: wsPath,
  });
  return `vless://${uuid}@${address}:${port}?${params.toString()}#${encodeURIComponent(remarks)}`;
}

export function buildVlessServerJson(opts: VlessWsPreset, listenPort = 10086): Record<string, unknown> {
  const wsPath = normalizeWsPath(opts.wsPath);
  const uuid = normalizeUuid(opts.uuid);
  return {
    log: { loglevel: 'warning' },
    inbounds: [
      {
        listen: '0.0.0.0',
        port: Math.max(1, Math.min(65535, Math.trunc(listenPort) || 10086)),
        protocol: 'vless',
        settings: {
          clients: [{ id: uuid, level: 0 }],
          decryption: 'none',
        },
        streamSettings: {
          network: 'ws',
          wsSettings: {
            path: wsPath,
          },
        },
      },
    ],
    outbounds: [
      { protocol: 'freedom', tag: 'direct' },
      { protocol: 'blackhole', tag: 'block' },
    ],
  };
}

export async function probeVlessWs(opts: {
  address: string;
  port: number;
  sni?: string;
  wsHost: string;
  wsPath: string;
  useTls?: boolean;
  allowInsecure?: boolean;
  timeoutMs?: number;
}): Promise<{ ok: boolean; statusCode: number | null; statusLine: string; latencyMs: number; message: string }> {
  const address = normalizeHost(opts.address, 'Adresse serveur');
  const wsHost = normalizeHost(opts.wsHost, 'Host WebSocket');
  const sni = normalizeHost(opts.sni || wsHost, 'SNI');
  const wsPath = normalizeWsPath(opts.wsPath);
  const port = Math.max(1, Math.min(65535, Math.trunc(Number(opts.port) || 443)));
  const useTls = opts.useTls !== undefined ? Boolean(opts.useTls) : port === 443;
  const allowInsecure = Boolean(opts.allowInsecure);
  const timeoutMs = Math.max(2000, Math.min(12000, Number(opts.timeoutMs) || 7000));

  const t0 = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let sock: net.Socket | tls.TLSSocket | null = null;
    const finish = (res: { ok: boolean; statusCode: number | null; statusLine: string; message: string }) => {
      if (settled) return;
      settled = true;
      try {
        sock?.destroy();
      } catch {
        // ignore
      }
      resolve({ ...res, latencyMs: Date.now() - t0 });
    };

    const wsKey = crypto.randomBytes(16).toString('base64');
    const req =
      `GET ${wsPath} HTTP/1.1\r\n` +
      `Host: ${wsHost}\r\n` +
      `Upgrade: websocket\r\n` +
      `Connection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${wsKey}\r\n` +
      `Sec-WebSocket-Version: 13\r\n` +
      `User-Agent: YoungBoyVPN/2.0\r\n\r\n`;

    let buf = '';
    const onData = (chunk: Buffer) => {
      buf += chunk.toString('latin1');
      const idx = buf.indexOf('\r\n');
      if (idx >= 0) {
        const statusLine = buf.slice(0, idx).trim();
        const m = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})/i);
        const code = m ? Number(m[1]) : null;
        if (code === 101) {
          finish({ ok: true, statusCode: 101, statusLine, message: `Handshake WebSocket 101 réussi (${wsHost}${wsPath})` });
        } else {
          let message = `Réponse HTTP ${code ?? 'inconnue'} sur ${wsHost}${wsPath}`;
          if (code === 302 && wsHost.startsWith('ais-dev-')) {
            message = `Adresse privée de prévisualisation (connexion Google requise, 302). Utilisez le domaine de votre site publié ou votre VPS.`;
          } else if (code === 404 && wsHost.startsWith('ais-pre-')) {
            message = `L'adresse ${wsHost} n'est pas active (404). Cliquez sur « Utiliser ce domaine » si vous êtes sur votre site publié, ou vérifiez le lien du panneau Publish.`;
          } else if (code === 404) {
            message = `Le domaine ${wsHost} a répondu 404 sur ${wsPath}. Vérifiez que le chemin existe et que cette version est bien republiée.`;
          }
          finish({
            ok: false,
            statusCode: code,
            statusLine: statusLine || 'Réponse invalide',
            message,
          });
        }
      }
    };

    const handleConnect = () => {
      sock?.write(req);
    };

    if (useTls) {
      sock = tls.connect(
        {
          host: address,
          port,
          servername: sni,
          rejectUnauthorized: !allowInsecure,
          ALPNProtocols: ['http/1.1'],
        },
        handleConnect
      );
    } else {
      sock = net.connect({ host: address, port }, handleConnect);
    }

    sock.setTimeout(timeoutMs, () => {
      finish({ ok: false, statusCode: null, statusLine: 'TIMEOUT', message: `Timeout vers ${address}:${port}` });
    });
    sock.on('data', onData);
    sock.on('error', (err) => {
      finish({ ok: false, statusCode: null, statusLine: 'ERROR', message: err.message || 'Erreur réseau' });
    });
    sock.on('end', () => {
      finish({ ok: false, statusCode: null, statusLine: 'EOF', message: 'Connexion fermée sans réponse HTTP' });
    });
  });
}

function parseVlessHeader(chunk: Buffer): {
  uuidHex: string;
  command: number;
  targetHost: string;
  targetPort: number;
  initialPayload: Buffer;
} | null {
  if (chunk.length < 24) return null;
  const version = chunk[0];
  if (version !== 0) return null;

  const uuidHex = chunk.subarray(1, 17).toString('hex');
  const addonsLen = chunk[17];
  let offset = 18 + addonsLen;
  if (chunk.length < offset + 4) return null;

  const command = chunk[offset];
  offset += 1;
  if (command !== 1 && command !== 2) return null; // 1=TCP, 2=UDP (DNS port 53)

  const targetPort = chunk.readUInt16BE(offset);
  offset += 2;
  if (targetPort < 1 || targetPort > 65535) return null;

  const addrType = chunk[offset];
  offset += 1;
  let targetHost = '';

  if (addrType === 1) {
    if (chunk.length < offset + 4) return null;
    targetHost = `${chunk[offset]}.${chunk[offset + 1]}.${chunk[offset + 2]}.${chunk[offset + 3]}`;
    offset += 4;
  } else if (addrType === 2) {
    if (chunk.length < offset + 1) return null;
    const len = chunk[offset];
    offset += 1;
    if (len < 1 || chunk.length < offset + len) return null;
    targetHost = chunk.subarray(offset, offset + len).toString('utf8');
    offset += len;
  } else if (addrType === 3) {
    if (chunk.length < offset + 16) return null;
    const groups: string[] = [];
    for (let i = 0; i < 16; i += 2) {
      groups.push(chunk.readUInt16BE(offset + i).toString(16));
    }
    targetHost = groups.join(':');
    offset += 16;
  } else {
    return null;
  }

  return {
    uuidHex,
    command,
    targetHost,
    targetPort,
    initialPayload: chunk.subarray(offset),
  };
}

export class VlessWsManager {
  private readonly filePath: string;
  private readonly wss: WebSocketServer;
  private state: VlessWsStoredState;
  private saveTimer: NodeJS.Timeout | null = null;
  private activeSockets = 0;
  private readonly maxConcurrent = 512;
  private readonly activeDeviceSockets = new Map<string, Map<string, number>>();

  constructor(dataDir: string, defaultHost = '') {
    this.filePath = path.join(dataDir, 'vless_ws.json');
    this.wss = new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
      maxPayload: 4 * 1024 * 1024,
    });
    this.state = this.loadState(defaultHost);
    this.setupWebSocketServer();
  }

  private loadState(defaultHost: string): VlessWsStoredState {
    const cleanHost = defaultHost.replace(/^https?:\/\//i, '').split('/')[0].trim() || 'votre-domaine.example.com';
    const defaultUuid = crypto.randomUUID();
    const defaults: VlessWsStoredState = {
      preset: {
        remarks: 'YoungBoy_VLESS',
        address: 'firebaseremoteconfig.googleapis.com',
        port: 443,
        sni: 'ws.batch.com',
        wsHost: cleanHost,
        wsPath: '/ybws',
        uuid: defaultUuid,
        allowInsecure: true,
      },
      accounts: [
        {
          id: `vws_${crypto.randomBytes(4).toString('hex')}`,
          label: 'Principal WebSocket',
          uuid: defaultUuid,
          wsPath: '/ybws',
          enabled: true,
          expiresAt: null,
          createdAt: new Date().toISOString(),
          bytesUp: 0,
          bytesDown: 0,
          connections: 0,
          lastSeenAt: null,
        },
      ],
    };
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && Array.isArray(parsed.accounts) && parsed.preset) {
          return {
            accounts: parsed.accounts,
            preset: {
              ...defaults.preset,
              ...parsed.preset,
            },
          };
        }
      }
    } catch {
      // ignore corrupt file, fall back to defaults
    }
    this.persistSync(defaults);
    return defaults;
  }

  private persistSync(target: VlessWsStoredState = this.state): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(target, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  private schedulePersist(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        this.persistSync();
      } catch {
        // ignore write errors
      }
    }, 2500);
    this.saveTimer.unref?.();
  }

  getState(fallbackHost = ''): { accounts: VlessWsAccount[]; preset: VlessWsPreset; activeConnections: number } {
    const cleanFallback = fallbackHost.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].trim();
    const preset = { ...this.state.preset };
    const fallbackIsPublic =
      Boolean(cleanFallback) &&
      cleanFallback !== 'localhost' &&
      !cleanFallback.startsWith('127.') &&
      !cleanFallback.startsWith('ais-dev-');
    const savedIsPlaceholderOrPreview =
      !preset.wsHost ||
      preset.wsHost === 'votre-domaine.example.com' ||
      preset.wsHost.startsWith('ais-dev-') ||
      preset.wsHost.startsWith('ais-pre-');
    if (cleanFallback && (!preset.wsHost || preset.wsHost === 'votre-domaine.example.com')) {
      preset.wsHost = cleanFallback;
    } else if (fallbackIsPublic && savedIsPlaceholderOrPreview && cleanFallback !== preset.wsHost) {
      preset.wsHost = cleanFallback;
    }
    return {
      accounts: this.state.accounts.map((a) => ({
        ...a,
        activeDevices: this.activeDeviceSockets.get(a.id)?.size || 0,
      })),
      preset,
      activeConnections: this.activeSockets,
    };
  }

  private extractClientIp(req: IncomingMessage): string {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const raw = fwd || String(req.socket.remoteAddress || 'unknown').trim();
    return raw.replace(/^::ffff:/i, '') || 'unknown';
  }

  private acquireDeviceSlot(account: VlessWsAccount, clientIp: string): boolean {
    let ipMap = this.activeDeviceSockets.get(account.id);
    if (!ipMap) {
      ipMap = new Map<string, number>();
      this.activeDeviceSockets.set(account.id, ipMap);
    }
    const alreadyConnected = ipMap.has(clientIp);
    const limit = Number(account.maxDevices || 0);
    if (!alreadyConnected && limit > 0 && ipMap.size >= limit) {
      return false;
    }
    ipMap.set(clientIp, (ipMap.get(clientIp) || 0) + 1);
    return true;
  }

  private releaseDeviceSlot(accountId: string, clientIp: string): void {
    const ipMap = this.activeDeviceSockets.get(accountId);
    if (!ipMap) return;
    const count = (ipMap.get(clientIp) || 0) - 1;
    if (count <= 0) {
      ipMap.delete(clientIp);
      if (ipMap.size === 0) this.activeDeviceSockets.delete(accountId);
    } else {
      ipMap.set(clientIp, count);
    }
  }

  private isQuotaExceeded(acc: VlessWsAccount): boolean {
    if (!acc.quotaBytes || acc.quotaBytes <= 0) return false;
    return acc.bytesUp + acc.bytesDown >= acc.quotaBytes;
  }

  getAccountById(id: string): VlessWsAccountView | null {
    const acc = this.state.accounts.find((a) => a.id === id);
    if (!acc) return null;
    return {
      ...acc,
      activeDevices: this.activeDeviceSockets.get(acc.id)?.size || 0,
    };
  }

  updatePreset(partial: Partial<VlessWsPreset>): VlessWsPreset {
    const merged: VlessWsPreset = {
      remarks: String(partial.remarks ?? this.state.preset.remarks).trim().slice(0, 64) || 'YoungBoy_VLESS',
      address: normalizeHost(partial.address ?? this.state.preset.address, 'Adresse serveur'),
      port: Math.max(1, Math.min(65535, Math.trunc(Number(partial.port ?? this.state.preset.port) || 443))),
      sni: normalizeHost(partial.sni ?? this.state.preset.sni, 'SNI'),
      wsHost: normalizeHost(partial.wsHost ?? this.state.preset.wsHost, 'Host WebSocket'),
      wsPath: normalizeWsPath(partial.wsPath ?? this.state.preset.wsPath),
      uuid: normalizeUuid(partial.uuid ?? this.state.preset.uuid),
      allowInsecure: Boolean(partial.allowInsecure ?? this.state.preset.allowInsecure),
    };
    this.state.preset = merged;
    this.persistSync();
    return merged;
  }

  createAccount(input: {
    label?: string;
    wsPath?: string;
    uuid?: string;
    clientPublicKey?: string;
    appFormat?: TunnelAppFormat;
    expiresDays?: number;
    quotaMb?: number | null;
    quotaGb?: number | null;
    maxDevices?: number | null;
  }): VlessWsAccountView {
    const label = String(input.label || 'Client VLESS').trim().slice(0, 64) || 'Client VLESS';
    const wsPath = normalizeWsPath(input.wsPath || this.state.preset.wsPath || '/ybws');
    const clientPublicKey = String(input.clientPublicKey || '').trim().slice(0, 256);
    const uuid = normalizeUuid(input.uuid || '');
    const appFormat: TunnelAppFormat =
      input.appFormat === 'dark' || input.appFormat === 'both' ? input.appFormat : 'npvs';
    const days = Number(input.expiresDays);
    const expiresAt =
      Number.isFinite(days) && days > 0
        ? new Date(Date.now() + Math.min(365, Math.trunc(days)) * 86_400_000).toISOString()
        : null;

    let quotaBytes: number | null = null;
    const rawGb = Number(input.quotaGb);
    const rawMb = Number(input.quotaMb);
    if (Number.isFinite(rawGb) && rawGb > 0) {
      quotaBytes = Math.round(rawGb * 1024 * 1024 * 1024);
    } else if (Number.isFinite(rawMb) && rawMb > 0) {
      quotaBytes = Math.round(rawMb * 1024 * 1024);
    }

    const rawDevices = Number(input.maxDevices);
    const maxDevices =
      Number.isFinite(rawDevices) && rawDevices > 0 ? Math.min(100, Math.trunc(rawDevices)) : null;

    if (this.state.accounts.some((a) => a.uuid.toLowerCase() === uuid.toLowerCase())) {
      throw new Error('Cet UUID existe déjà.');
    }

    const account: VlessWsAccount = {
      id: `vws_${crypto.randomBytes(4).toString('hex')}`,
      label,
      uuid,
      wsPath,
      clientPublicKey: clientPublicKey || undefined,
      appFormat,
      quotaBytes,
      maxDevices,
      enabled: true,
      expiresAt,
      createdAt: new Date().toISOString(),
      bytesUp: 0,
      bytesDown: 0,
      connections: 0,
      lastSeenAt: null,
    };
    this.state.accounts.unshift(account);
    this.persistSync();
    return { ...account, activeDevices: 0 };
  }

  updateAccount(
    id: string,
    patch: {
      label?: string;
      wsPath?: string;
      clientPublicKey?: string;
      appFormat?: TunnelAppFormat;
      enabled?: boolean;
      regenerateUuid?: boolean;
      resetUsage?: boolean;
      expiresDays?: number | null;
      quotaMb?: number | null;
      quotaGb?: number | null;
      maxDevices?: number | null;
    }
  ): VlessWsAccountView {
    const acc = this.state.accounts.find((a) => a.id === id);
    if (!acc) throw new Error('Compte VLESS WebSocket introuvable.');
    if (patch.label !== undefined) acc.label = String(patch.label).trim().slice(0, 64) || acc.label;
    if (patch.wsPath !== undefined) acc.wsPath = normalizeWsPath(patch.wsPath);
    if (patch.clientPublicKey !== undefined) {
      acc.clientPublicKey = String(patch.clientPublicKey).trim().slice(0, 256) || undefined;
    }
    if (patch.appFormat === 'npvs' || patch.appFormat === 'dark' || patch.appFormat === 'both') {
      acc.appFormat = patch.appFormat;
    }
    if (patch.enabled !== undefined) acc.enabled = Boolean(patch.enabled);
    if (patch.regenerateUuid) acc.uuid = crypto.randomUUID();
    if (patch.resetUsage) {
      acc.bytesUp = 0;
      acc.bytesDown = 0;
    }
    if (patch.expiresDays === null) {
      acc.expiresAt = null;
    } else if (patch.expiresDays !== undefined) {
      const days = Number(patch.expiresDays);
      acc.expiresAt =
        Number.isFinite(days) && days > 0
          ? new Date(Date.now() + Math.min(365, Math.trunc(days)) * 86_400_000).toISOString()
          : null;
    }
    if (patch.quotaGb === null || patch.quotaMb === null) {
      acc.quotaBytes = null;
    } else if (patch.quotaGb !== undefined) {
      const gb = Number(patch.quotaGb);
      acc.quotaBytes = Number.isFinite(gb) && gb > 0 ? Math.round(gb * 1024 * 1024 * 1024) : null;
    } else if (patch.quotaMb !== undefined) {
      const mb = Number(patch.quotaMb);
      acc.quotaBytes = Number.isFinite(mb) && mb > 0 ? Math.round(mb * 1024 * 1024) : null;
    }
    if (patch.maxDevices === null) {
      acc.maxDevices = null;
    } else if (patch.maxDevices !== undefined) {
      const md = Number(patch.maxDevices);
      acc.maxDevices = Number.isFinite(md) && md > 0 ? Math.min(100, Math.trunc(md)) : null;
    }
    this.persistSync();
    return { ...acc, activeDevices: this.activeDeviceSockets.get(acc.id)?.size || 0 };
  }

  deleteAccount(id: string): void {
    const idx = this.state.accounts.findIndex((a) => a.id === id);
    if (idx < 0) throw new Error('Compte VLESS WebSocket introuvable.');
    this.state.accounts.splice(idx, 1);
    this.persistSync();
  }

  private getRequestPath(req: IncomingMessage): string {
    const raw = (req.url || '/').split('?')[0];
    if (raw.length > 1 && raw.endsWith('/')) return raw.slice(0, -1);
    return raw;
  }

  canHandleUpgrade(req: IncomingMessage): boolean {
    const reqPath = this.getRequestPath(req);
    return this.state.accounts.some((a) => a.enabled && a.wsPath === reqPath);
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (this.activeSockets >= this.maxConcurrent) {
      socket.destroy();
      return;
    }
    if ('setNoDelay' in socket && typeof (socket as net.Socket).setNoDelay === 'function') {
      (socket as net.Socket).setNoDelay(true);
    }
    if ('setKeepAlive' in socket && typeof (socket as net.Socket).setKeepAlive === 'function') {
      (socket as net.Socket).setKeepAlive(true, 15_000);
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit('connection', ws, req);
    });
  }

  private findAccountForRequest(reqPath: string, uuidHex: string): VlessWsAccount | null {
    const presented = Buffer.from(uuidHex, 'hex');
    if (presented.length !== 16) return null;
    const now = Date.now();
    for (const acc of this.state.accounts) {
      if (!acc.enabled || acc.wsPath !== reqPath) continue;
      if (acc.expiresAt && Date.parse(acc.expiresAt) <= now) continue;
      if (this.isQuotaExceeded(acc)) continue;
      const expected = uuidToBuffer(acc.uuid);
      if (expected.length === 16 && crypto.timingSafeEqual(expected, presented)) {
        return acc;
      }
    }
    return null;
  }

  private setupWebSocketServer(): void {
    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const reqPath = this.getRequestPath(req);
      const clientIp = this.extractClientIp(req);
      let remote: net.Socket | null = null;
      let udpSocket: dgram.Socket | null = null;
      let udpBuffer: Buffer = Buffer.alloc(0);
      let udpTargetIp = '';
      let udpTargetPort = 0;
      let isUdpMode = false;
      let remoteConnected = false;
      let pendingChunks: Buffer[] = [];
      let account: VlessWsAccount | null = null;
      let deviceSlotAcquired = false;
      let headerParsed = false;
      let headerSent = false;
      let closed = false;
      let isAlive = true;
      let idleTimer: NodeJS.Timeout | null = null;
      let pingTimer: NodeJS.Timeout | null = null;
      let backpressureTimer: NodeJS.Timeout | null = null;

      this.activeSockets += 1;

      const resetIdle = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => cleanup(), isUdpMode ? 120_000 : 10 * 60_000);
        idleTimer.unref?.();
      };

      const sendWsBinary = (payload: Buffer) => {
        if (closed || ws.readyState !== ws.OPEN) return;
        try {
          ws.send(payload, { binary: true });
        } catch {
          cleanup();
        }
      };

      const scheduleResume = () => {
        if (backpressureTimer || closed || !remote || remote.destroyed) return;
        backpressureTimer = setTimeout(() => {
          backpressureTimer = null;
          if (closed || !remote || remote.destroyed) return;
          if (ws.bufferedAmount < 512 * 1024) {
            remote.resume();
          } else {
            scheduleResume();
          }
        }, 15);
        backpressureTimer.unref?.();
      };

      const flushUdpBuffer = () => {
        while (udpBuffer.length >= 2 && udpSocket && !closed) {
          const pktLen = udpBuffer.readUInt16BE(0);
          if (pktLen === 0) {
            udpBuffer = udpBuffer.subarray(2);
            continue;
          }
          if (pktLen > 65507) {
            cleanup();
            return;
          }
          if (udpBuffer.length < 2 + pktLen) return;
          const pkt = udpBuffer.subarray(2, 2 + pktLen);
          udpBuffer = udpBuffer.subarray(2 + pktLen);
          try {
            udpSocket.send(pkt, udpTargetPort, udpTargetIp);
            if (account) {
              account.bytesUp += pkt.length;
              this.schedulePersist();
            }
          } catch {
            cleanup();
            return;
          }
        }
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        pendingChunks = [];
        udpBuffer = Buffer.alloc(0);
        if (deviceSlotAcquired && account) {
          this.releaseDeviceSlot(account.id, clientIp);
          deviceSlotAcquired = false;
        }
        this.activeSockets = Math.max(0, this.activeSockets - 1);
        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (backpressureTimer) {
          clearTimeout(backpressureTimer);
          backpressureTimer = null;
        }
        try {
          remote?.destroy();
        } catch {
          // ignore
        }
        try {
          udpSocket?.close();
        } catch {
          // ignore
        }
        try {
          if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
            ws.close();
          }
        } catch {
          // ignore
        }
      };

      ws.on('pong', () => {
        isAlive = true;
      });

      // Keepalive 25s pour éviter les coupures silencieuses (Cloud Run / opérateurs mobiles)
      // et libérer rapidement les sockets morts qui bloqueraient le quota d'appareils.
      pingTimer = setInterval(() => {
        if (closed || ws.readyState !== ws.OPEN) {
          cleanup();
          return;
        }
        if (!isAlive) {
          cleanup();
          return;
        }
        isAlive = false;
        try {
          ws.ping();
        } catch {
          cleanup();
        }
      }, 25_000);
      pingTimer.unref?.();

      resetIdle();

      ws.on('message', async (raw) => {
        if (closed) return;
        resetIdle();
        if (account && this.isQuotaExceeded(account)) {
          cleanup();
          return;
        }
        const chunk = Buffer.isBuffer(raw)
          ? raw
          : Array.isArray(raw)
            ? Buffer.concat(raw as Buffer[])
            : Buffer.from(raw as ArrayBuffer);

        if (!headerParsed) {
          headerParsed = true;
          const parsed = parseVlessHeader(chunk);
          if (!parsed) {
            cleanup();
            return;
          }
          const matched = this.findAccountForRequest(reqPath, parsed.uuidHex);
          if (!matched) {
            cleanup();
            return;
          }
          if (!this.acquireDeviceSlot(matched, clientIp)) {
            cleanup();
            return;
          }
          deviceSlotAcquired = true;
          account = matched;
          account.connections += 1;
          account.lastSeenAt = new Date().toISOString();
          this.schedulePersist();

          if (parsed.command === 2) {
            // Relais UDP authentifié vers toute destination publique (les IP privées/métadonnées cloud restent bloquées côté serveur par resolveSafeTarget)
            isUdpMode = true;
            udpTargetPort = parsed.targetPort;
            if (parsed.initialPayload.length > 0) {
              udpBuffer = Buffer.concat([udpBuffer, parsed.initialPayload]);
            }
            let resolvedDnsIp: string;
            try {
              resolvedDnsIp = await resolveSafeTarget(parsed.targetHost);
            } catch {
              cleanup();
              return;
            }
            if (closed) return;
            udpTargetIp = resolvedDnsIp;
            const family = net.isIPv6(resolvedDnsIp) ? 'udp6' : 'udp4';
            udpSocket = dgram.createSocket(family);
            udpSocket.on('message', (msg) => {
              if (closed || ws.readyState !== ws.OPEN) return;
              resetIdle();
              const lenPrefix = Buffer.alloc(2);
              lenPrefix.writeUInt16BE(msg.length, 0);
              if (!headerSent) {
                headerSent = true;
                sendWsBinary(Buffer.concat([Buffer.from([0x00, 0x00]), lenPrefix, msg]));
              } else {
                sendWsBinary(Buffer.concat([lenPrefix, msg]));
              }
              if (account) {
                account.bytesDown += msg.length;
                this.schedulePersist();
              }
            });
            udpSocket.on('error', () => cleanup());
            udpSocket.on('close', () => cleanup());
            flushUdpBuffer();
            return;
          }

          if (parsed.initialPayload.length > 0) {
            pendingChunks.push(parsed.initialPayload);
          }

          let resolvedIp: string;
          try {
            resolvedIp = await resolveSafeTarget(parsed.targetHost);
          } catch {
            cleanup();
            return;
          }
          if (closed) return;

          remote = net.connect({ host: resolvedIp, port: parsed.targetPort });
          remote.setNoDelay(true);
          remote.setKeepAlive(true, 15_000);
          remote.setTimeout(5 * 60_000, () => cleanup());

          remote.once('connect', () => {
            if (closed || !remote) return;
            remoteConnected = true;
            if (pendingChunks.length > 0) {
              let sentBytes = 0;
              try {
                for (const pending of pendingChunks) {
                  remote.write(pending);
                  sentBytes += pending.length;
                }
              } catch {
                cleanup();
                return;
              }
              pendingChunks = [];
              if (account && sentBytes > 0) {
                account.bytesUp += sentBytes;
                this.schedulePersist();
              }
            }
          });

          remote.on('data', (data: Buffer) => {
            if (closed || ws.readyState !== ws.OPEN) return;
            resetIdle();
            if (!headerSent) {
              headerSent = true;
              sendWsBinary(Buffer.concat([Buffer.from([0x00, 0x00]), data]));
            } else {
              sendWsBinary(data);
            }
            if (ws.bufferedAmount > 1024 * 1024 && remote && !remote.destroyed) {
              remote.pause();
              scheduleResume();
            }
            if (account) {
              account.bytesDown += data.length;
              this.schedulePersist();
            }
          });

          remote.on('error', () => cleanup());
          remote.on('close', () => cleanup());
          return;
        }

        if (isUdpMode) {
          if (udpBuffer.length + chunk.length > 131072) {
            cleanup();
            return;
          }
          udpBuffer = Buffer.concat([udpBuffer, chunk]);
          if (udpSocket) flushUdpBuffer();
          return;
        }

        if (remote && remoteConnected && !remote.destroyed) {
          try {
            remote.write(chunk);
          } catch {
            cleanup();
            return;
          }
          if (account) {
            account.bytesUp += chunk.length;
            this.schedulePersist();
          }
        } else if (!closed) {
          pendingChunks.push(chunk);
        }
      });

      ws.on('close', () => cleanup());
      ws.on('error', () => cleanup());
    });
  }
}
