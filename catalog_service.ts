import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';

export interface RuntimeEnvFieldSpec {
  key: string;
  label: string;
  group: 'server' | 'udp' | 'supervision' | 'telegram';
  type: 'text' | 'number' | 'boolean' | 'select';
  options?: string[];
  placeholder?: string;
  description: string;
  defaultValue: string;
}

export interface SecretEnvStatusSpec {
  key: string;
  label: string;
  configured: boolean;
  maskedPreview: string;
  source: 'env' | 'file' | 'unset';
  description: string;
}

export const RUNTIME_ENV_SPECS: RuntimeEnvFieldSpec[] = [
  {
    key: 'APP_URL',
    label: 'URL publique de l’application (APP_URL)',
    group: 'server',
    type: 'text',
    placeholder: 'https://votre-domaine.up.railway.app',
    description: 'Utilisée pour Keep-Alive HTTPS et l’enregistrement du webhook Telegram.',
    defaultValue: '',
  },
  {
    key: 'ADMIN_USERNAME',
    label: 'Identifiant Admin principal',
    group: 'server',
    type: 'text',
    placeholder: 'admin',
    description: 'Nom d’utilisateur administrateur par défaut.',
    defaultValue: 'admin',
  },
  {
    key: 'UDP_PUBLIC_HOST',
    label: 'IP ou domaine public du serveur UDP (UDP_PUBLIC_HOST)',
    group: 'udp',
    type: 'text',
    placeholder: '195.x.x.x ou spdnx.scriptdarnix.icu',
    description: 'Hôte VPS utilisé pour les profils UDP Custom, ZIVPN et Hysteria2.',
    defaultValue: '',
  },
  {
    key: 'UDP_CUSTOM_PORT',
    label: 'Port UDP Request / Custom',
    group: 'udp',
    type: 'number',
    placeholder: '41234',
    description: 'Port d’écoute du daemon UDP Custom sur votre VPS (1-65535).',
    defaultValue: '41234',
  },
  {
    key: 'ZIVPN_DEFAULT_PORT',
    label: 'Port ZIVPN par défaut',
    group: 'udp',
    type: 'number',
    placeholder: '5667',
    description: 'Port principal ZIVPN UDP sur votre VPS (souvent 5667).',
    defaultValue: '5667',
  },
  {
    key: 'ZIVPN_OBFS',
    label: 'Clé OBFS ZIVPN',
    group: 'udp',
    type: 'text',
    placeholder: 'zivpn',
    description: 'Paramètre obfs envoyé aux clients ZIVPN.',
    defaultValue: 'zivpn',
  },
  {
    key: 'HYSTERIA_DEFAULT_PORT',
    label: 'Port Hysteria2 par défaut',
    group: 'udp',
    type: 'number',
    placeholder: '443',
    description: 'Port principal Hysteria v2/v1.',
    defaultValue: '443',
  },
  {
    key: 'HYSTERIA_DEFAULT_PORT_HOPPING',
    label: 'Plage Port-Hopping UDP',
    group: 'udp',
    type: 'text',
    placeholder: '6000-19999',
    description: 'Plage de ports UDP redirigée (ex: 6000-19999 ou 20000-50000).',
    defaultValue: '6000-19999',
  },
  {
    key: 'UDP_SUPERVISION_HOST',
    label: 'Interface d’écoute Supervision UDP',
    group: 'supervision',
    type: 'text',
    placeholder: '0.0.0.0',
    description: 'Gardez 0.0.0.0 pour écouter sur toutes les interfaces IPv4.',
    defaultValue: '0.0.0.0',
  },
  {
    key: 'UDP_SUPERVISION_PORT',
    label: 'Port Récepteur Supervision UDP',
    group: 'supervision',
    type: 'number',
    placeholder: '41234',
    description: 'Port du récepteur HMAC YB1 côté serveur.',
    defaultValue: '41234',
  },
  {
    key: 'TRACKING_UDP_ENABLED',
    label: 'Récepteur Tracking UDP secondaire',
    group: 'supervision',
    type: 'boolean',
    options: ['true', 'false'],
    description: 'Active ou désactive le récepteur Tracking UDP YB1 sur TRACKING_UDP_PORT.',
    defaultValue: 'true',
  },
  {
    key: 'TRACKING_UDP_BIND',
    label: 'Bind Tracking UDP',
    group: 'supervision',
    type: 'text',
    placeholder: '0.0.0.0',
    description: 'Adresse locale d’écoute du socket Tracking UDP.',
    defaultValue: '0.0.0.0',
  },
  {
    key: 'TRACKING_UDP_PORT',
    label: 'Port Tracking UDP',
    group: 'supervision',
    type: 'number',
    placeholder: '47999',
    description: 'Port d’écoute Tracking UDP (défaut 47999).',
    defaultValue: '47999',
  },
  {
    key: 'UDP_ALLOWED_SERVER_IPS',
    label: 'IPs VPS autorisées (liste CSV)',
    group: 'supervision',
    type: 'text',
    placeholder: 'Laissez vide pour accepter tout agent HMAC valide',
    description: 'Optionnel : restreindre les paquets HMAC YB1 à certaines IPs sources.',
    defaultValue: '',
  },
  {
    key: 'TELEGRAM_MODE',
    label: 'Mode Bot Telegram',
    group: 'telegram',
    type: 'select',
    options: ['auto', 'polling', 'webhook'],
    description: 'auto bascule entre webhook (si APP_URL HTTPS) et polling.',
    defaultValue: 'auto',
  },
  {
    key: 'TELEGRAM_ADMIN_CHAT_IDS',
    label: 'Chat IDs Admin Telegram (CSV)',
    group: 'telegram',
    type: 'text',
    placeholder: 'Ex: 5123456789',
    description: 'Identifiants Telegram ayant les droits administrateur sur le bot.',
    defaultValue: '',
  },
  {
    key: 'TELEGRAM_ALLOWED_CHAT_IDS',
    label: 'Chat IDs autorisés (CSV, mode privé)',
    group: 'telegram',
    type: 'text',
    placeholder: 'Vide si bot semi-public actif',
    description: 'Liste optionnelle d’IDs autorisés lorsque l’accès public est coupé.',
    defaultValue: '',
  },
];

const SECRET_SPECS: Array<{ key: string; label: string; description: string }> = [
  {
    key: 'DATABASE_URL',
    label: 'URI PostgreSQL / Supabase (Secret)',
    description: 'Stockage principal persistant (géré via Secrets ou carte PostgreSQL).',
  },
  {
    key: 'TELEGRAM_BOT_TOKEN',
    label: 'Token Bot Telegram (Secret)',
    description: 'Jeton BotFather configuré dans les Secrets.',
  },
  {
    key: 'SESSION_SECRET',
    label: 'Clé de session JWT (Secret)',
    description: 'Signature des sessions web et tokens API mobile.',
  },
  {
    key: 'DATA_KEY',
    label: 'Clé chiffrement AES-256 (Secret)',
    description: 'Protection des mots de passe SSH stockés localement.',
  },
  {
    key: 'ADMIN_PASSWORD',
    label: 'Mot de passe Admin (Secret)',
    description: 'Configuré via Secrets ou setup initial.',
  },
  {
    key: 'UDP_SUPERVISION_SECRET',
    label: 'Secret HMAC Supervision UDP',
    description: 'Authentifie les paquets YB1 des agents VPS.',
  },
];

const RUNTIME_ENV_FILE = 'runtime-env.json';

function maskSecret(val: string): string {
  const s = val.trim();
  if (!s) return '';
  if (s.length <= 6) return '***';
  return `${s.slice(0, 3)}***${s.slice(-3)} (${s.length} car.)`;
}

export function loadSavedRuntimeEnv(dataDir: string): Record<string, string> {
  const filePath = path.join(dataDir, RUNTIME_ENV_FILE);
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    const allowedKeys = new Set(RUNTIME_ENV_SPECS.map((s) => s.key));
    for (const [k, v] of Object.entries(parsed)) {
      if (allowedKeys.has(k) && typeof v === 'string') {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function applySavedRuntimeEnv(dataDir: string): Record<string, string> {
  const saved = loadSavedRuntimeEnv(dataDir);
  for (const [k, v] of Object.entries(saved)) {
    if (v !== undefined) {
      process.env[k] = v;
    }
  }
  return saved;
}

export function getRuntimeEnvPayload(dataDir: string): {
  fields: Array<RuntimeEnvFieldSpec & { value: string; savedOverride: boolean }>;
  secrets: SecretEnvStatusSpec[];
  updatedAt: number | null;
} {
  const saved = loadSavedRuntimeEnv(dataDir);
  const filePath = path.join(dataDir, RUNTIME_ENV_FILE);
  let updatedAt: number | null = null;
  try {
    if (fs.existsSync(filePath)) {
      updatedAt = Math.round(fs.statSync(filePath).mtimeMs);
    }
  } catch {
    updatedAt = null;
  }

  const fields = RUNTIME_ENV_SPECS.map((spec) => {
    const hasOverride = Object.prototype.hasOwnProperty.call(saved, spec.key);
    const rawVal = hasOverride ? saved[spec.key] : process.env[spec.key] ?? spec.defaultValue;
    return {
      ...spec,
      value: String(rawVal ?? ''),
      savedOverride: hasOverride,
    };
  });

  const secrets: SecretEnvStatusSpec[] = SECRET_SPECS.map((s) => {
    let val = String(process.env[s.key] || '').trim();
    let source: 'env' | 'file' | 'unset' = val ? 'env' : 'unset';
    if (!val && s.key === 'DATABASE_URL') {
      const pgFile = path.join(dataDir, '.postgres_url');
      if (fs.existsSync(pgFile)) {
        val = String(fs.readFileSync(pgFile, 'utf8') || '').trim();
        if (val) source = 'file';
      }
    }
    if (!val && s.key === 'UDP_SUPERVISION_SECRET') {
      const supFile = path.join(dataDir, '.supervision_secret');
      if (fs.existsSync(supFile)) {
        val = String(fs.readFileSync(supFile, 'utf8') || '').trim();
        if (val) source = 'file';
      }
    }
    return {
      ...s,
      configured: Boolean(val),
      maskedPreview: val ? maskSecret(val) : 'Non configuré',
      source,
    };
  });

  return { fields, secrets, updatedAt };
}

export function validateAndSaveRuntimeEnv(
  dataDir: string,
  incoming: Record<string, unknown>
): Record<string, string> {
  const current = loadSavedRuntimeEnv(dataDir);
  const specMap = new Map(RUNTIME_ENV_SPECS.map((s) => [s.key, s]));
  const next: Record<string, string> = { ...current };

  for (const [k, raw] of Object.entries(incoming || {})) {
    const spec = specMap.get(k);
    if (!spec) continue;
    const strVal = String(raw ?? '').trim();

    if (spec.key === 'APP_URL' && strVal) {
      if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(strVal)) {
        throw new Error('APP_URL invalide : doit commencer par https:// ou http://.');
      }
    }
    if (spec.key === 'UDP_PUBLIC_HOST' && strVal) {
      if (/\s/.test(strVal) || strVal.includes('://') || !/^[a-z0-9.-]+$/i.test(strVal)) {
        throw new Error('UDP_PUBLIC_HOST invalide : saisissez une IP ou un nom de domaine sans http:// (ex: spdnx.scriptdarnix.icu ou 195.x.x.x).');
      }
    }
    if (spec.type === 'number' && strVal) {
      const num = Number(strVal);
      if (!Number.isInteger(num) || num < 1 || num > 65535) {
        throw new Error(`${spec.key} invalide : port entre 1 et 65535 requis.`);
      }
    }
    if (spec.key === 'HYSTERIA_DEFAULT_PORT_HOPPING' && strVal) {
      if (!/^\d{1,5}-\d{1,5}$/.test(strVal)) {
        throw new Error('HYSTERIA_DEFAULT_PORT_HOPPING invalide (ex: 6000-19999).');
      }
    }
    if (spec.type === 'boolean' && strVal) {
      if (strVal !== 'true' && strVal !== 'false') {
        throw new Error(`${spec.key} doit être "true" ou "false".`);
      }
    }
    if (spec.key === 'TELEGRAM_MODE' && strVal) {
      if (!['auto', 'polling', 'webhook'].includes(strVal.toLowerCase())) {
        throw new Error('TELEGRAM_MODE doit être auto, polling ou webhook.');
      }
    }

    const normalized = spec.key === 'APP_URL' ? strVal.replace(/\/+$/, '') : strVal;
    next[k] = normalized;
    process.env[k] = normalized;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const targetFile = path.join(dataDir, RUNTIME_ENV_FILE);
  const tmpFile = `${targetFile}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpFile, targetFile);
  return next;
}

export interface WrgEndpointSpec {
  privateKey: string;
  address: string;
  serverPublicKey: string;
  endpointHost: string;
  endpointPort: number;
  wsPath: string;
  hostHeader: string;
  dns: string;
}

export interface WrgRelayConfig extends WrgEndpointSpec {
  relayId: number;
  label: string;
  displayName: string;
  country: string;
  flag: string;
}

export interface WrgBundleConfig {
  name: string;
  unlimited: boolean;
  allocatedBytes: number;
  usedBytes: number;
  remainingBytes: number;
  peerActive: boolean;
  expiresAtEpochMillis: number | null;
  transferUnlimited: boolean;
  wg?: WrgEndpointSpec;
  wgs: WrgRelayConfig[];
  modes: string[];
  source?: string;
}

const WRG_CUSTOM_FILE = 'orange-wrg-custom.json';

function normalizeWrgEndpoint(raw: any): WrgEndpointSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const endpointHost = String(raw.endpointHost || '').trim();
  const privateKey = String(raw.privateKey || '').trim();
  const serverPublicKey = String(raw.serverPublicKey || '').trim();
  const address = String(raw.address || '').trim();
  const hostHeader = String(raw.hostHeader || endpointHost).trim();
  const endpointPort = Number(raw.endpointPort || 80);
  let wsPath = String(raw.wsPath || '/wg').trim() || '/wg';
  if (!wsPath.startsWith('/')) wsPath = `/${wsPath}`;
  const dns = String(raw.dns || '1.1.1.1').trim() || '1.1.1.1';
  if (!endpointHost || !privateKey || !serverPublicKey || !address) return null;
  if (!Number.isInteger(endpointPort) || endpointPort < 1 || endpointPort > 65535) return null;
  return {
    privateKey,
    address,
    serverPublicKey,
    endpointHost,
    endpointPort,
    wsPath,
    hostHeader,
    dns,
  };
}

export function normalizeWrgBundle(raw: any, source = 'config'): WrgBundleConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Configuration WRG invalide (objet JSON attendu).');
  }
  const wg = normalizeWrgEndpoint(raw.wg);
  const rawWgs = Array.isArray(raw.wgs) ? raw.wgs : [];
  const wgs: WrgRelayConfig[] = [];
  rawWgs.forEach((item: any, idx: number) => {
    const ep = normalizeWrgEndpoint(item);
    if (!ep) return;
    wgs.push({
      relayId: Number(item?.relayId || idx + 1),
      label: String(item?.label || `relay-${idx + 1}`).trim(),
      displayName: String(item?.displayName || item?.label || `Relais ${idx + 1}`).trim(),
      country: String(item?.country || '').trim().toUpperCase(),
      flag: String(item?.flag || '🌐').trim(),
      ...ep,
    });
  });

  if (wgs.length === 0 && wg) {
    wgs.push({
      relayId: 1,
      label: 'primary',
      displayName: 'Serveur Principal',
      country: 'DE',
      flag: '🇩🇪',
      ...wg,
    });
  }
  if (wgs.length === 0) {
    throw new Error('Aucun relais WRG valide trouvé dans wg/wgs.');
  }

  const rawModes = Array.isArray(raw.modes) ? raw.modes.map((m: unknown) => String(m).toUpperCase()) : [];
  const modes = rawModes.includes('WRG') ? rawModes : ['WRG', ...rawModes];

  return {
    name: String(raw.name || 'orange-wrg').trim() || 'orange-wrg',
    unlimited: Boolean(raw.unlimited),
    allocatedBytes: Math.max(0, Number(raw.allocatedBytes || 0)),
    usedBytes: Math.max(0, Number(raw.usedBytes || 0)),
    remainingBytes: Math.max(0, Number(raw.remainingBytes || 0)),
    peerActive: raw.peerActive !== false,
    expiresAtEpochMillis: raw.expiresAtEpochMillis != null ? Number(raw.expiresAtEpochMillis) : null,
    transferUnlimited: Boolean(raw.transferUnlimited),
    wg: wg || wgs[0],
    wgs,
    modes,
    source,
  };
}

export function loadWrgBundle(appRoot: string, dataDir?: string): WrgBundleConfig | null {
  const candidates: Array<{ file: string; source: string }> = [];
  if (dataDir) {
    candidates.push({ file: path.join(dataDir, WRG_CUSTOM_FILE), source: 'custom' });
  }
  candidates.push(
    { file: path.join(appRoot, 'config', 'orange-wrg.json'), source: 'config' },
    { file: path.join(appRoot, 'mobile', 'android', 'app', 'src', 'main', 'assets', 'configs', 'orange-wrg.json'), source: 'assets' }
  );

  for (const cand of candidates) {
    if (!fs.existsSync(cand.file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(cand.file, 'utf8'));
      return normalizeWrgBundle(parsed, cand.source);
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function validateAndSaveWrgBundle(dataDir: string, rawInput: string | Record<string, unknown>): WrgBundleConfig {
  const parsed = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
  const normalized = normalizeWrgBundle(parsed, 'custom');
  fs.mkdirSync(dataDir, { recursive: true });
  const targetFile = path.join(dataDir, WRG_CUSTOM_FILE);
  const tmpFile = `${targetFile}.tmp`;
  const { source: _ignored, ...persistable } = normalized;
  fs.writeFileSync(tmpFile, JSON.stringify(persistable, null, 2), 'utf8');
  fs.renameSync(tmpFile, targetFile);
  return normalized;
}

export interface RawCatalogJson {
  Version?: string;
  Message?: string;
  defTime?: number;
  addTime?: number;
  Servers?: any[];
  Tweaks?: any[];
}

export interface MobileCatalogSummary {
  version: string;
  message: string;
  defTimeMin: number;
  addTimeMin: number;
  servers: Array<{
    index: number;
    name: string;
    flag: string;
    info: string;
    protocol: number;
    protocolLabel: string;
    serverIpHost: string;
    hosts: string[];
    tcpPort: number;
    sslPort: number;
    dropBearPort: number;
    proxyPort: number;
    udpPort: number;
    cloudFrontDns: boolean;
    serverDnsMode: number;
    autoLogin: boolean;
    username: string;
    hasOvpnCert: boolean;
    hasSlowDns: boolean;
    slowDnsNs: string;
    hasUdp: boolean;
    udpOpenPort: string;
    udpObfs: string;
    hasV2ray: boolean;
    v2rayType: number;
    v2rayPath: string;
    hasWrg?: boolean;
    wrg?: WrgRelayConfig;
  }>;
  tweaks: Array<{
    index: number;
    name: string;
    flag: string;
    info: string;
    mode: number;
    sni: string;
    proxyHost: string;
    proxyPort: number;
    payload: string;
    useOvpnServer: boolean;
    useSshServer: boolean;
    useV2rayConfig: boolean;
    useWrgServer?: boolean;
    wsPath?: string;
    v2rayJson: string;
    v2Sni: string;
    isCameroon: boolean;
  }>;
  wrgConfig?: WrgBundleConfig | null;
  rawCatalog: RawCatalogJson;
}

const PROTOCOL_NAMES: Record<number, string> = {
  0: 'OVPN',
  1: 'SSH',
  2: 'SLOWDNS',
  3: 'UDP',
  4: 'V2RAY',
  7: 'WRG',
};

export function loadMobileCatalog(appRoot: string, dataDir?: string): MobileCatalogSummary {
  const candidates = [
    path.join(appRoot, 'config', 'server-vpn-hana-pro-vpn-decoded.json'),
    path.join(appRoot, 'mobile', 'android', 'app', 'src', 'main', 'assets', 'server-vpn-hana-pro-vpn-decoded.json'),
    path.join(appRoot, 'public', 'assets', 'aistudio', 'server-vpn-hana-pro-vpn-decoded_f2f5e2b2.json'),
  ];
  let raw: RawCatalogJson = { Version: '4.2.7', Servers: [], Tweaks: [] };
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        raw = JSON.parse(fs.readFileSync(p, 'utf8'));
        break;
      } catch {
        // try next candidate
      }
    }
  }

  const servers: MobileCatalogSummary['servers'] = (Array.isArray(raw.Servers) ? raw.Servers : []).map((s, index) => {
    const proto = Number(s?.Protocol ?? 0);
    const rawHost = String(s?.ServerIPHost || '').trim();
    const hosts = rawHost
      .split(';')
      .map((h) => h.trim())
      .filter(Boolean);
    return {
      index,
      name: String(s?.Name || `Server ${index + 1}`),
      flag: String(s?.Flag || ''),
      info: String(s?.Info || 'Stable | Fast | Universal'),
      protocol: proto,
      protocolLabel: PROTOCOL_NAMES[proto] || `PROTO_${proto}`,
      serverIpHost: rawHost,
      hosts,
      tcpPort: Number(s?.TCPPort || 1194) || 1194,
      sslPort: Number(s?.SSLPort || 443) || 443,
      dropBearPort: Number(s?.DropBear || 80) || 80,
      proxyPort: Number(s?.ProxyPort || 80) || 80,
      udpPort: Number(s?.OpenVPNUDPPort || 110) || 110,
      cloudFrontDns: Boolean(s?.CloudFrontDNS),
      serverDnsMode: Number(s?.ServerDnsMode ?? 0),
      autoLogin: Boolean(s?.AutoLogin),
      username: String(s?.Username || ''),
      hasOvpnCert: Boolean(s?.OpenVPNCertificate && String(s.OpenVPNCertificate).trim()),
      hasSlowDns: Boolean(s?.SlowDNS?.DNSTTNS),
      slowDnsNs: String(s?.SlowDNS?.DNSTTNS || ''),
      hasUdp: Boolean(s?.UDP),
      udpOpenPort: String(s?.UDP?.UDPOpenPort || ''),
      udpObfs: String(s?.UDP?.UDPObfs || ''),
      hasV2ray: Boolean(s?.V2ray),
      v2rayType: Number(s?.V2ray?.v2rayType ?? 0),
      v2rayPath: String(s?.V2ray?.Path || ''),
    };
  });

  const tweaks: MobileCatalogSummary['tweaks'] = (Array.isArray(raw.Tweaks) ? raw.Tweaks : []).map((t, index) => {
    const name = String(t?.Name || `Tweak ${index + 1}`);
    const isCameroon = /cameroon|cameroun|camtel|🇨🇲/i.test(name);
    return {
      index,
      name,
      flag: String(t?.Flag || ''),
      info: String(t?.Info || ''),
      mode: Number(t?.Mode ?? 2),
      sni: String(t?.Sni || ''),
      proxyHost: String(t?.ProxyHost || ''),
      proxyPort: Number(t?.ProxyPort || 80) || 80,
      payload: String(t?.Payload || ''),
      useOvpnServer: Boolean(t?.UseOVPNServer),
      useSshServer: Boolean(t?.UseSSHServer),
      useV2rayConfig: Boolean(t?.useV2rayConfig),
      v2rayJson: String(t?.v2rayjson || ''),
      v2Sni: String(t?.v2Sni || ''),
      isCameroon,
    };
  });

  const wrgConfig = loadWrgBundle(appRoot, dataDir);
  if (wrgConfig && wrgConfig.wgs.length > 0) {
    for (const relay of wrgConfig.wgs) {
      const idx = servers.length;
      servers.push({
        index: idx,
        name: `Orange WRG · ${relay.flag} ${relay.displayName} (${relay.label})`,
        flag: relay.flag,
        info: `WRG ${relay.hostHeader} · ${relay.endpointHost}:${relay.endpointPort}${relay.wsPath}`,
        protocol: 7,
        protocolLabel: 'WRG',
        serverIpHost: relay.endpointHost,
        hosts: [relay.endpointHost],
        tcpPort: relay.endpointPort,
        sslPort: relay.endpointPort,
        dropBearPort: relay.endpointPort,
        proxyPort: relay.endpointPort,
        udpPort: 51820,
        cloudFrontDns: /cloudfront/i.test(relay.label),
        serverDnsMode: 0,
        autoLogin: Boolean(wrgConfig.peerActive),
        username: wrgConfig.name,
        hasOvpnCert: false,
        hasSlowDns: false,
        slowDnsNs: '',
        hasUdp: false,
        udpOpenPort: '',
        udpObfs: '',
        hasV2ray: false,
        v2rayType: 0,
        v2rayPath: relay.wsPath,
        hasWrg: true,
        wrg: relay,
      });
    }

    const defaultWrg = wrgConfig.wg || wrgConfig.wgs[0];
    tweaks.push({
      index: tweaks.length,
      name: '🇨🇲Cameroon Orange WRG ⚡ (WireGuard WS)',
      flag: 'cm.png',
      info: `Orange WRG · ${defaultWrg.hostHeader} -> ${defaultWrg.endpointHost}:${defaultWrg.endpointPort}${defaultWrg.wsPath}`,
      mode: 9,
      sni: defaultWrg.hostHeader,
      proxyHost: defaultWrg.endpointHost,
      proxyPort: defaultWrg.endpointPort,
      payload: '',
      useOvpnServer: false,
      useSshServer: false,
      useV2rayConfig: false,
      useWrgServer: true,
      wsPath: defaultWrg.wsPath,
      v2rayJson: '',
      v2Sni: '',
      isCameroon: true,
    });
  }

  return {
    version: String(raw.Version || '4.2.7'),
    message: String(raw.Message || ''),
    defTimeMin: Number(raw.defTime || 360),
    addTimeMin: Number(raw.addTime || 300),
    servers,
    tweaks,
    wrgConfig,
    rawCatalog: raw,
  };
}

export interface ServerProbeResult {
  ok: boolean;
  host: string;
  port: number;
  protocol: string;
  tcpReachable: boolean;
  tlsReachable: boolean;
  wsSplitHandshaked: boolean;
  latencyMs: number | null;
  statusBanner: string;
  details: string;
}

function unescapePayload(rawPayload: string, hostHeader: string, proxyPort: number): string {
  return rawPayload
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
    .replace(/\[crlf\]/gi, '\r\n')
    .replace(/\[lf\]/gi, '\n')
    .replace(/\[cr\]/gi, '\r')
    .replace(/\[ua\]/gi, 'YoungBoyVPN/2.0')
    .replace(/\[host_port\]/gi, `${hostHeader}:${proxyPort}`)
    .replace(/\[host\]/gi, hostHeader);
}

export async function probeServerAndTweak(opts: {
  host: string;
  port?: number;
  protocol?: string;
  proxyHost?: string;
  proxyPort?: number;
  payload?: string;
  sni?: string;
  wsPath?: string;
  hostHeader?: string;
  useTls?: boolean;
  timeoutMs?: number;
}): Promise<ServerProbeResult> {
  const host = String(opts.host || '').trim().split(';')[0].trim();
  const port = Number(opts.port || 443);
  const proxyHost = String(opts.proxyHost || '').trim();
  const proxyPort = Number(opts.proxyPort || 80);
  const targetConnectHost = proxyHost && proxyHost !== '[Default]' ? proxyHost : host;
  const targetConnectPort = proxyHost ? proxyPort : port;
  const timeoutMs = Math.min(10_000, Math.max(1500, Number(opts.timeoutMs || 5500)));

  if (!targetConnectHost || !/^[a-z0-9._-]+$/i.test(targetConnectHost) || !Number.isInteger(targetConnectPort) || targetConnectPort < 1 || targetConnectPort > 65535) {
    return {
      ok: false,
      host: targetConnectHost || host,
      port: targetConnectPort,
      protocol: String(opts.protocol || 'TCP'),
      tcpReachable: false,
      tlsReachable: false,
      wsSplitHandshaked: false,
      latencyMs: null,
      statusBanner: '',
      details: 'Hôte ou port invalide.',
    };
  }

  // Case 0: WRG (WireGuard over WebSocket HTTP Upgrade probe)
  if (String(opts.protocol || '').toUpperCase() === 'WRG' || opts.wsPath) {
    const t0 = Date.now();
    const wsPath = (String(opts.wsPath || '/wg').trim() || '/wg').replace(/^(?!\/)/, '/');
    const wsHostHeader = String(opts.hostHeader || opts.sni || host || targetConnectHost).trim();
    const wsKey = crypto.randomBytes(16).toString('base64');
    const reqText =
      `GET ${wsPath} HTTP/1.1\r\n` +
      `Host: ${wsHostHeader}\r\n` +
      `Upgrade: websocket\r\n` +
      `Connection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${wsKey}\r\n` +
      `Sec-WebSocket-Version: 13\r\n` +
      `User-Agent: YoungBoyVPN/2.0\r\n\r\n`;

    return await new Promise<ServerProbeResult>((resolve) => {
      const sock = net.connect({ host: targetConnectHost, port: targetConnectPort });
      let finished = false;
      let buf = Buffer.alloc(0);
      const finish = (res: ServerProbeResult) => {
        if (finished) return;
        finished = true;
        sock.destroy();
        resolve(res);
      };
      sock.setTimeout(timeoutMs);
      sock.on('connect', () => {
        sock.write(reqText);
      });
      sock.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        const sep = buf.indexOf('\r\n\r\n');
        if (sep === -1 && buf.length < 4096) return;
        const headerText = (sep >= 0 ? buf.subarray(0, sep) : buf).toString('latin1');
        const lines = headerText.split('\r\n');
        const statusLine = (lines[0] || '').trim();
        const serverHdr = lines.find((l) => /^server:/i.test(l))?.split(':').slice(1).join(':').trim() || '';
        const is101 = /^HTTP\/1\.[01]\s+101\b/i.test(statusLine);
        finish({
          ok: is101,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: 'WRG',
          tcpReachable: true,
          tlsReachable: false,
          wsSplitHandshaked: is101,
          latencyMs: Date.now() - t0,
          statusBanner: serverHdr ? `${statusLine} (${serverHdr})` : statusLine,
          details: is101
            ? `Tunnel WRG WebSocket ${wsPath} validé via Host: ${wsHostHeader} (${Date.now() - t0} ms)`
            : `Endpoint TCP/Edge joignable (${statusLine || 'réponse HTTP'}) sur ${targetConnectHost}:${targetConnectPort} · Host: ${wsHostHeader}`,
        });
      });
      sock.on('timeout', () => {
        finish({
          ok: false,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: 'WRG',
          tcpReachable: false,
          tlsReachable: false,
          wsSplitHandshaked: false,
          latencyMs: null,
          statusBanner: '',
          details: `Timeout WRG vers ${targetConnectHost}:${targetConnectPort}${wsPath}`,
        });
      });
      sock.on('error', (err) => {
        finish({
          ok: false,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: 'WRG',
          tcpReachable: false,
          tlsReachable: false,
          wsSplitHandshaked: false,
          latencyMs: null,
          statusBanner: '',
          details: err?.message || 'Erreur socket WRG',
        });
      });
      sock.on('end', () => {
        const firstLine = buf.toString('latin1').split(/\r?\n/)[0]?.trim() || '';
        finish({
          ok: /^HTTP\/1\.[01]\s+101\b/i.test(firstLine),
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: 'WRG',
          tcpReachable: Boolean(firstLine),
          tlsReachable: false,
          wsSplitHandshaked: /^HTTP\/1\.[01]\s+101\b/i.test(firstLine),
          latencyMs: Date.now() - t0,
          statusBanner: firstLine,
          details: firstLine ? `Réponse HTTP : ${firstLine}` : 'Connexion fermée sans réponse',
        });
      });
    });
  }

  // Case 1: Split HTTP Payload probe via proxyHost:proxyPort targeting host
  const rawPayload = String(opts.payload || '').trim();
  if (rawPayload && !opts.useTls) {
    const t0 = Date.now();
    const effectiveHost = host || targetConnectHost;
    const rendered = unescapePayload(rawPayload, effectiveHost, targetConnectPort);
    const finalPayload = rendered.endsWith('\r\n\r\n') ? rendered : `${rendered}\r\n\r\n`;

    return await new Promise<ServerProbeResult>((resolve) => {
      const sock = net.connect({ host: targetConnectHost, port: targetConnectPort });
      let finished = false;
      let buf = Buffer.alloc(0);
      const statuses: string[] = [];

      const finish = (res: ServerProbeResult) => {
        if (finished) return;
        finished = true;
        sock.destroy();
        resolve(res);
      };

      sock.setTimeout(timeoutMs);
      sock.on('connect', () => {
        sock.write(finalPayload);
      });
      sock.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length > 0) {
          const asLatin1 = buf.toString('latin1');
          if (asLatin1.startsWith('SSH-')) {
            const firstLine = asLatin1.split(/\r?\n/)[0].trim();
            statuses.push(firstLine);
            finish({
              ok: true,
              host: targetConnectHost,
              port: targetConnectPort,
              protocol: String(opts.protocol || 'SSH+PAYLOAD'),
              tcpReachable: true,
              tlsReachable: false,
              wsSplitHandshaked: true,
              latencyMs: Date.now() - t0,
              statusBanner: statuses.join(' -> '),
              details: `Handshake réussi via ${targetConnectHost}:${targetConnectPort}`,
            });
            return;
          }
          const sep = buf.indexOf('\r\n\r\n');
          if (sep === -1) break;
          const headerText = buf.subarray(0, sep).toString('latin1');
          const lines = headerText.split('\r\n');
          const statusLine = lines[0] || '';
          statuses.push(statusLine);
          if (/^HTTP\/1\.[01]\s+(101|200)\b/i.test(statusLine)) {
            finish({
              ok: true,
              host: targetConnectHost,
              port: targetConnectPort,
              protocol: String(opts.protocol || 'WS-SPLIT'),
              tcpReachable: true,
              tlsReachable: false,
              wsSplitHandshaked: true,
              latencyMs: Date.now() - t0,
              statusBanner: statuses.join(' -> '),
              details: `Tunnel HTTP Upgrade validé (${statusLine})`,
            });
            return;
          }
          let contentLen = 0;
          for (const l of lines.slice(1)) {
            const m = /^content-length:\s*(\d+)/i.exec(l);
            if (m) contentLen = Number(m[1]);
          }
          const totalFrame = sep + 4 + contentLen;
          if (buf.length < totalFrame) break;
          buf = buf.subarray(totalFrame);
        }
      });
      sock.on('timeout', () => {
        finish({
          ok: false,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: String(opts.protocol || 'WS-SPLIT'),
          tcpReachable: statuses.length > 0,
          tlsReachable: false,
          wsSplitHandshaked: false,
          latencyMs: null,
          statusBanner: statuses.join(' -> '),
          details: 'Délai dépassé avant réponse 101/200.',
        });
      });
      sock.on('error', (err) => {
        finish({
          ok: false,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: String(opts.protocol || 'WS-SPLIT'),
          tcpReachable: false,
          tlsReachable: false,
          wsSplitHandshaked: false,
          latencyMs: null,
          statusBanner: statuses.join(' -> '),
          details: err?.message || 'Erreur socket',
        });
      });
      sock.on('end', () => {
        finish({
          ok: false,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: String(opts.protocol || 'WS-SPLIT'),
          tcpReachable: statuses.length > 0,
          tlsReachable: false,
          wsSplitHandshaked: false,
          latencyMs: null,
          statusBanner: statuses.join(' -> '),
          details: statuses.length ? `Connexion fermée après : ${statuses.join(' -> ')}` : 'Connexion fermée sans réponse',
        });
      });
    });
  }

  // Case 2: TLS + optional SNI + WS probe, or plain TCP probe
  const t0 = Date.now();
  if (opts.useTls || targetConnectPort === 443) {
    return await new Promise<ServerProbeResult>((resolve) => {
      let done = false;
      const sock = tls.connect({
        host: targetConnectHost,
        port: targetConnectPort,
        servername: opts.sni || targetConnectHost,
        rejectUnauthorized: false,
        timeout: timeoutMs,
      });
      const finish = (res: ServerProbeResult) => {
        if (done) return;
        done = true;
        sock.destroy();
        resolve(res);
      };
      sock.on('secureConnect', () => {
        const wsHost = host || targetConnectHost;
        sock.write(
          `GET / HTTP/1.1\r\nHost: ${wsHost}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nUser-Agent: YoungBoyVPN/2.0\r\n\r\n`
        );
      });
      sock.once('data', (chunk) => {
        const firstLine = chunk.toString('latin1').split(/\r?\n/)[0].trim();
        const is101 = /^HTTP\/1\.[01]\s+(101|200)\b/i.test(firstLine) || firstLine.startsWith('SSH-');
        finish({
          ok: true,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: String(opts.protocol || 'TLS'),
          tcpReachable: true,
          tlsReachable: true,
          wsSplitHandshaked: is101,
          latencyMs: Date.now() - t0,
          statusBanner: firstLine,
          details: `TLS OK (${firstLine})`,
        });
      });
      sock.setTimeout(timeoutMs, () => {
        finish({
          ok: false,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: String(opts.protocol || 'TLS'),
          tcpReachable: false,
          tlsReachable: false,
          wsSplitHandshaked: false,
          latencyMs: null,
          statusBanner: '',
          details: 'Timeout TLS',
        });
      });
      sock.on('error', (err) => {
        finish({
          ok: false,
          host: targetConnectHost,
          port: targetConnectPort,
          protocol: String(opts.protocol || 'TLS'),
          tcpReachable: false,
          tlsReachable: false,
          wsSplitHandshaked: false,
          latencyMs: null,
          statusBanner: '',
          details: err?.message || 'Erreur TLS',
        });
      });
    });
  }

  return await new Promise<ServerProbeResult>((resolve) => {
    let done = false;
    const sock = net.connect({ host: targetConnectHost, port: targetConnectPort });
    const finish = (res: ServerProbeResult) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(res);
    };
    sock.setTimeout(timeoutMs);
    sock.on('connect', () => {
      finish({
        ok: true,
        host: targetConnectHost,
        port: targetConnectPort,
        protocol: String(opts.protocol || 'TCP'),
        tcpReachable: true,
        tlsReachable: false,
        wsSplitHandshaked: false,
        latencyMs: Date.now() - t0,
        statusBanner: `TCP ${targetConnectPort} OPEN`,
        details: `Port TCP ${targetConnectPort} joignable (${Date.now() - t0} ms)`,
      });
    });
    sock.on('timeout', () => {
      finish({
        ok: false,
        host: targetConnectHost,
        port: targetConnectPort,
        protocol: String(opts.protocol || 'TCP'),
        tcpReachable: false,
        tlsReachable: false,
        wsSplitHandshaked: false,
        latencyMs: null,
        statusBanner: '',
        details: `Timeout TCP :${targetConnectPort}`,
      });
    });
    sock.on('error', (err) => {
      finish({
        ok: false,
        host: targetConnectHost,
        port: targetConnectPort,
        protocol: String(opts.protocol || 'TCP'),
        tcpReachable: false,
        tlsReachable: false,
        wsSplitHandshaked: false,
        latencyMs: null,
        statusBanner: '',
        details: err?.message || 'Erreur TCP',
      });
    });
  });
}
