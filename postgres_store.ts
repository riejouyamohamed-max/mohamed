import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';

export interface PostgresStatus {
  configured: boolean;
  connected: boolean;
  maskedUrl: string;
  host: string;
  database: string;
  lastSyncAt: number | null;
  lastError: string;
}

export interface ParsedPgCandidate {
  connectionString: string;
  maskedUrl: string;
  host: string;
  database: string;
  useSsl: boolean;
}

function safeDecodeUriPart(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

/**
 * Normalizes postgres:// or postgresql:// URIs even when username or password contains
 * unescaped reserved characters like '@', '#', ':', or '/'.
 */
export function normalizePostgresConnectionString(rawUrl: string): string | null {
  const clean = String(rawUrl || '').trim();
  if (!clean) return null;
  const protoMatch = clean.match(/^(postgres(?:ql)?):\/\/(.+)$/i);
  if (!protoMatch) return null;

  const proto = protoMatch[1].toLowerCase() === 'postgres' ? 'postgres:' : 'postgresql:';
  const rest = protoMatch[2];
  const slashIdx = rest.indexOf('/');
  const queryIdx = rest.indexOf('?');
  let splitIdx = -1;
  if (slashIdx !== -1 && queryIdx !== -1) splitIdx = Math.min(slashIdx, queryIdx);
  else if (slashIdx !== -1) splitIdx = slashIdx;
  else if (queryIdx !== -1) splitIdx = queryIdx;

  const authority = splitIdx === -1 ? rest : rest.slice(0, splitIdx);
  let pathAndQuery = splitIdx === -1 ? '/postgres' : rest.slice(splitIdx);
  if (pathAndQuery.startsWith('?')) pathAndQuery = `/postgres${pathAndQuery}`;
  if (!pathAndQuery || pathAndQuery === '/') pathAndQuery = '/postgres';

  const atIdx = authority.lastIndexOf('@');
  let normalizedAuthority = authority;
  if (atIdx !== -1) {
    const userInfo = authority.slice(0, atIdx);
    const hostPort = authority.slice(atIdx + 1);
    if (!hostPort) return null;
    const colonIdx = userInfo.indexOf(':');
    if (colonIdx !== -1) {
      const rawUser = safeDecodeUriPart(userInfo.slice(0, colonIdx));
      const rawPass = safeDecodeUriPart(userInfo.slice(colonIdx + 1));
      normalizedAuthority = `${encodeURIComponent(rawUser)}:${encodeURIComponent(rawPass)}@${hostPort}`;
    } else {
      const rawUser = safeDecodeUriPart(userInfo);
      normalizedAuthority = `${encodeURIComponent(rawUser)}@${hostPort}`;
    }
  }

  try {
    const u = new URL(`${proto}//${normalizedAuthority}${pathAndQuery}`);
    if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') return null;
    if (!u.pathname || u.pathname === '/') u.pathname = '/postgres';
    return u.toString();
  } catch {
    return null;
  }
}

export function maskDatabaseUrl(rawUrl: string): string {
  try {
    const normalized = normalizePostgresConnectionString(rawUrl) || rawUrl;
    const u = new URL(normalized);
    const user = u.username ? `${safeDecodeUriPart(u.username)}:***@` : '';
    const port = u.port ? `:${u.port}` : '';
    return `${u.protocol}//${user}${u.hostname}${port}${u.pathname || '/postgres'}`;
  } catch {
    return '***';
  }
}

export function buildPgCandidates(rawInput?: string): ParsedPgCandidate[] {
  const raw = String(
    rawInput ||
      process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      process.env.SUPABASE_DB_URL ||
      ''
  ).trim();
  if (!raw) return [];

  const urlsToTry: string[] = [];
  const pushNormalized = (candidateStr: string) => {
    const norm = normalizePostgresConnectionString(candidateStr);
    if (norm && !urlsToTry.includes(norm)) urlsToTry.push(norm);
  };

  pushNormalized(raw);

  // Common Supabase typo guard: db.<ref>.supabase.com -> db.<ref>.supabase.co
  const baseNorm = normalizePostgresConnectionString(raw);
  if (baseNorm) {
    try {
      const u = new URL(baseNorm);
      if (/^db\.[a-z0-9-]+\.supabase\.com$/i.test(u.hostname)) {
        u.hostname = u.hostname.replace(/\.supabase\.com$/i, '.supabase.co');
        if (!u.pathname || u.pathname === '/') u.pathname = '/postgres';
        pushNormalized(u.toString());
      }
    } catch {
      // ignore
    }
  }

  return urlsToTry.map((connectionString) => {
    const u = new URL(connectionString);
    const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
    const sslParam = (u.searchParams.get('sslmode') || '').toLowerCase();
    const useSsl = sslParam !== 'disable' && !isLocal;
    return {
      connectionString,
      maskedUrl: maskDatabaseUrl(connectionString),
      host: u.hostname,
      database: (u.pathname || '/postgres').replace(/^\//, '') || 'postgres',
      useSsl,
    };
  });
}

function toBigIntOrNull(val: unknown): number | null {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function toIntOrNull(val: unknown): number | null {
  const n = Number(val);
  return Number.isInteger(n) ? n : null;
}

export class PostgresPersistence {
  private dataDir: string;
  private pool: Pool | null = null;
  private activeCandidate: ParsedPgCandidate | null = null;
  private configured = false;
  private connected = false;
  private lastSyncAt: number | null = null;
  private lastError = '';
  private syncTimerStore: NodeJS.Timeout | null = null;
  private syncTimerYb: NodeJS.Timeout | null = null;
  private syncTimerSup: NodeJS.Timeout | null = null;
  private pendingStoreData: Record<string, any> | null = null;
  private pendingYbData: Record<string, any> | null = null;
  private pendingSupData: Record<string, any> | null = null;
  private syncChain: Promise<void> = Promise.resolve();
  private onLog?: (level: string, msg: string) => void;
  private lastHydrated = false;

  constructor(dataDir: string, onLog?: (level: string, msg: string) => void) {
    this.dataDir = dataDir;
    this.onLog = onLog;
  }

  didHydrate(): boolean {
    return this.lastHydrated;
  }

  private resolveEncKey(): Buffer | null {
    const rawKey = (process.env.DATA_KEY || process.env.SESSION_SECRET || '').trim();
    if (rawKey) return crypto.createHash('sha256').update(rawKey).digest();
    const keyFile = path.join(this.dataDir, '.runtime_key');
    if (fs.existsSync(keyFile)) {
      const k = fs.readFileSync(keyFile, 'utf8').trim();
      if (k.length >= 16) return crypto.createHash('sha256').update(k).digest();
    }
    return null;
  }

  private loadSavedUrl(): string {
    const encFile = path.join(this.dataDir, '.pg_uri.enc');
    if (!fs.existsSync(encFile)) return '';
    try {
      const key = this.resolveEncKey();
      if (!key) return '';
      const raw = fs.readFileSync(encFile, 'utf8').trim();
      const [ivHex, tagHex, encHex] = raw.split('.');
      if (!ivHex || !tagHex || !encHex) return '';
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      return Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  }

  saveRuntimeUrl(rawUrl: string): void {
    const clean = String(rawUrl || '').trim();
    if (!clean) return;
    fs.mkdirSync(this.dataDir, { recursive: true });
    let key = this.resolveEncKey();
    if (!key) {
      const keyFile = path.join(this.dataDir, '.runtime_key');
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(keyFile, generated, { encoding: 'utf8', mode: 0o600 });
      key = crypto.createHash('sha256').update(generated).digest();
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
    const packed = [iv.toString('hex'), cipher.getAuthTag().toString('hex'), enc.toString('hex')].join('.');
    fs.writeFileSync(path.join(this.dataDir, '.pg_uri.enc'), packed, { encoding: 'utf8', mode: 0o600 });
  }

  isConnected(): boolean {
    return this.connected && Boolean(this.pool);
  }

  getStatus(): PostgresStatus {
    return {
      configured: this.configured,
      connected: this.connected,
      maskedUrl: this.activeCandidate?.maskedUrl || '',
      host: this.activeCandidate?.host || '',
      database: this.activeCandidate?.database || '',
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
    };
  }

  private log(level: string, msg: string): void {
    if (this.onLog) {
      this.onLog(level, msg);
    } else if (level === 'ERROR' || level === 'WARNING') {
      console.warn(`[postgres] ${msg}`);
    } else {
      console.log(`[postgres] ${msg}`);
    }
  }

  async bootstrap(overrideUrl?: string): Promise<boolean> {
    this.lastHydrated = false;
    const effectiveInput =
      overrideUrl ||
      process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      process.env.SUPABASE_DB_URL ||
      this.loadSavedUrl() ||
      '';
    const candidates = buildPgCandidates(effectiveInput);
    if (!candidates.length) {
      this.configured = false;
      this.connected = false;
      this.lastError = '';
      return false;
    }

    this.configured = true;
    await this.closePool();

    for (const candidate of candidates) {
      const pool = new Pool({
        connectionString: candidate.connectionString,
        ssl: candidate.useSsl ? { rejectUnauthorized: false } : false,
        max: 5,
        idleTimeoutMillis: 15_000,
        connectionTimeoutMillis: 6_000,
        allowExitOnIdle: true,
      });
      pool.on('error', (err) => {
        this.lastError = err?.message || String(err);
      });

      try {
        await pool.query('SELECT 1');
        this.pool = pool;
        this.activeCandidate = candidate;
        this.connected = true;
        this.lastError = '';
        await this.ensureSchema();
        this.lastHydrated = await this.hydrateLocalFiles();
        this.log('INFO', `Stockage permanent PostgreSQL connecté (${candidate.host}/${candidate.database}).`);
        return true;
      } catch (err: any) {
        this.lastError = err?.message || String(err);
        await pool.end().catch(() => {});
      }
    }

    this.connected = false;
    this.activeCandidate = candidates[0];
    this.log(
      'WARNING',
      `PostgreSQL indisponible (${this.lastError}) — repli temporaire sur le stockage JSON local.`
    );
    return false;
  }

  private async ensureSchema(): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS yb_kv_state (
        key TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS yb_users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        role TEXT NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        telegram_chat_id TEXT NOT NULL DEFAULT '',
        max_daily_creations INTEGER,
        max_active_configs INTEGER,
        creations_today INTEGER NOT NULL DEFAULT 0,
        total_creations INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS yb_accounts (
        id INTEGER PRIMARY KEY,
        owner_id INTEGER,
        owner_name TEXT NOT NULL DEFAULT '',
        owner_role TEXT NOT NULL DEFAULT 'admin',
        telegram_chat_id TEXT NOT NULL DEFAULT '',
        full_username TEXT NOT NULL DEFAULT '',
        server_address TEXT NOT NULL DEFAULT '',
        server_name TEXT NOT NULL DEFAULT '',
        port TEXT NOT NULL DEFAULT '',
        expires_at_ms BIGINT,
        created_at BIGINT,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS yb_profiles (
        id INTEGER PRIMARY KEY,
        owner_id INTEGER NOT NULL DEFAULT 0,
        owner_name TEXT NOT NULL DEFAULT '',
        label TEXT NOT NULL DEFAULT '',
        app TEXT NOT NULL,
        sshhost TEXT NOT NULL DEFAULT '',
        port INTEGER NOT NULL DEFAULT 80,
        sshuser TEXT NOT NULL DEFAULT '',
        distribution TEXT NOT NULL DEFAULT '',
        source_account_id INTEGER,
        created_ms BIGINT NOT NULL,
        expires_ms BIGINT NOT NULL,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS yb_public_users (
        chat_id TEXT PRIMARY KEY,
        username TEXT NOT NULL DEFAULT '',
        first_name TEXT NOT NULL DEFAULT '',
        web_user_id INTEGER,
        suspended BOOLEAN NOT NULL DEFAULT FALSE,
        creations_today INTEGER NOT NULL DEFAULT 0,
        total_creations INTEGER NOT NULL DEFAULT 0,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS yb_history (
        id INTEGER PRIMARY KEY,
        owner_id INTEGER NOT NULL DEFAULT 0,
        owner_name TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        app TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        ts BIGINT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS yb_audit_logs (
        id INTEGER PRIMARY KEY,
        actor_id INTEGER,
        actor_name TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL,
        target TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        ts BIGINT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        role TEXT NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        telegram_chat_id TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS supervised_users (
        ssh_username TEXT PRIMARY KEY,
        owner_id INTEGER,
        owner_name TEXT NOT NULL DEFAULT '',
        owner_role TEXT NOT NULL DEFAULT 'admin',
        server_address TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'DÉCONNECTÉ',
        blocked BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS servers (
        server_id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        host TEXT NOT NULL DEFAULT '',
        region TEXT NOT NULL DEFAULT '',
        authorized BOOLEAN NOT NULL DEFAULT TRUE,
        last_seen_at BIGINT,
        last_seq BIGINT NOT NULL DEFAULT 0,
        active_sessions_count INTEGER NOT NULL DEFAULT 0,
        online_users_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'HORS LIGNE',
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE servers ADD COLUMN IF NOT EXISTS active_sessions_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE servers ADD COLUMN IF NOT EXISTS online_users_count INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE IF NOT EXISTS connection_events (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL DEFAULT '',
        seq BIGINT NOT NULL DEFAULT 0,
        type TEXT NOT NULL DEFAULT 'heartbeat',
        event_type TEXT NOT NULL DEFAULT 'heartbeat',
        server_id TEXT NOT NULL DEFAULT '',
        ssh_username TEXT NOT NULL DEFAULT '',
        session_id TEXT NOT NULL DEFAULT '',
        remote_ip TEXT NOT NULL DEFAULT '',
        rx_bytes BIGINT NOT NULL DEFAULT 0,
        tx_bytes BIGINT NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'udp',
        detail TEXT NOT NULL DEFAULT '',
        ts BIGINT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE connection_events ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'heartbeat';
      ALTER TABLE connection_events ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'heartbeat';

      CREATE TABLE IF NOT EXISTS active_sessions (
        session_key TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        server_id TEXT NOT NULL,
        server_host TEXT NOT NULL DEFAULT '',
        ssh_username TEXT NOT NULL,
        remote_ip TEXT NOT NULL DEFAULT '',
        started_at BIGINT NOT NULL,
        last_seen_at BIGINT NOT NULL,
        rx_bytes BIGINT NOT NULL DEFAULT 0,
        tx_bytes BIGINT NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'udp',
        uncertain BOOLEAN NOT NULL DEFAULT FALSE,
        seq BIGINT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE active_sessions ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'udp';

      CREATE TABLE IF NOT EXISTS reseller_accounts (
        user_id INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        role TEXT NOT NULL,
        telegram_chat_id TEXT NOT NULL DEFAULT '',
        active BOOLEAN NOT NULL DEFAULT TRUE,
        accounts_managed INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS account_usage (
        ssh_username TEXT PRIMARY KEY,
        owner_id INTEGER,
        owner_name TEXT NOT NULL DEFAULT '',
        owner_role TEXT NOT NULL DEFAULT 'admin',
        telegram_chat_id TEXT NOT NULL DEFAULT '',
        server_address TEXT NOT NULL DEFAULT '',
        rx_bytes BIGINT NOT NULL DEFAULT 0,
        tx_bytes BIGINT NOT NULL DEFAULT 0,
        total_bytes BIGINT NOT NULL DEFAULT 0,
        bandwidth_limit_bytes BIGINT NOT NULL DEFAULT 0,
        blocked BOOLEAN NOT NULL DEFAULT FALSE,
        blocked_reason TEXT NOT NULL DEFAULT '',
        blocked_at BIGINT,
        last_connected_at BIGINT,
        last_disconnected_at BIGINT,
        last_activity_at BIGINT,
        last_remote_ip TEXT NOT NULL DEFAULT '',
        last_server_id TEXT NOT NULL DEFAULT '',
        data JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT NOT NULL DEFAULT '';
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS server_address TEXT NOT NULL DEFAULT '';
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS blocked_at BIGINT;
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS last_connected_at BIGINT;
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS last_disconnected_at BIGINT;
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS last_activity_at BIGINT;
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS last_remote_ip TEXT NOT NULL DEFAULT '';
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS last_server_id TEXT NOT NULL DEFAULT '';
      ALTER TABLE account_usage ADD COLUMN IF NOT EXISTS data JSONB NOT NULL DEFAULT '{}'::jsonb;

      CREATE TABLE IF NOT EXISTS hysteria_configs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        version TEXT NOT NULL DEFAULT 'v2',
        server_host TEXT NOT NULL DEFAULT '',
        port INTEGER NOT NULL DEFAULT 443,
        port_hopping TEXT NOT NULL DEFAULT '',
        owner_id INTEGER,
        owner_name TEXT NOT NULL DEFAULT '',
        owner_role TEXT NOT NULL DEFAULT 'admin',
        uri TEXT NOT NULL DEFAULT '',
        data JSONB NOT NULL,
        created_at BIGINT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE hysteria_configs ADD COLUMN IF NOT EXISTS port_hopping TEXT NOT NULL DEFAULT '';
      ALTER TABLE hysteria_configs ADD COLUMN IF NOT EXISTS owner_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE hysteria_configs ADD COLUMN IF NOT EXISTS owner_role TEXT NOT NULL DEFAULT 'admin';
      ALTER TABLE hysteria_configs ADD COLUMN IF NOT EXISTS uri TEXT NOT NULL DEFAULT '';

      CREATE INDEX IF NOT EXISTS idx_yb_accounts_expires ON yb_accounts (expires_at_ms);
      CREATE INDEX IF NOT EXISTS idx_yb_profiles_expires ON yb_profiles (expires_ms);
      CREATE INDEX IF NOT EXISTS idx_yb_profiles_owner ON yb_profiles (owner_id);
      CREATE INDEX IF NOT EXISTS idx_yb_accounts_owner ON yb_accounts (owner_id);
      CREATE INDEX IF NOT EXISTS idx_conn_events_user_ts ON connection_events (ssh_username, ts DESC);
      CREATE INDEX IF NOT EXISTS idx_active_sessions_user ON active_sessions (ssh_username);
    `);
  }

  private async hydrateLocalFiles(): Promise<boolean> {
    if (!this.pool) return false;
    fs.mkdirSync(this.dataDir, { recursive: true });
    let hydrated = false;

    const { rows } = await this.pool.query<{
      key: string;
      payload: any;
      updated_ms: string;
    }>(`SELECT key, payload, (EXTRACT(EPOCH FROM updated_at) * 1000)::bigint::text AS updated_ms FROM yb_kv_state`);

    const remoteMap = new Map<string, { payload: any; updatedMs: number }>();
    for (const r of rows) {
      remoteMap.set(r.key, { payload: r.payload, updatedMs: Number(r.updated_ms || 0) });
    }

    // 1. Restore .runtime_key & .supervision_secret first so AES/HMAC secrets stay consistent on fresh containers
    const keyFile = path.join(this.dataDir, '.runtime_key');
    const remoteKey = remoteMap.get('runtime_key');
    if (remoteKey?.payload?.key && !fs.existsSync(keyFile)) {
      fs.writeFileSync(keyFile, String(remoteKey.payload.key), { encoding: 'utf8', mode: 0o600 });
      hydrated = true;
    }
    const supSecretFile = path.join(this.dataDir, '.supervision_secret');
    const remoteSupSecret = remoteMap.get('supervision_secret');
    if (remoteSupSecret?.payload?.secret && !fs.existsSync(supSecretFile)) {
      fs.writeFileSync(supSecretFile, String(remoteSupSecret.payload.secret), { encoding: 'utf8', mode: 0o600 });
      hydrated = true;
    }

    // 2. Helper to decide whether remote JSON should hydrate local JSON
    const shouldRestoreFile = (
      filePath: string,
      remoteUpdatedMs: number,
      isLocalEmptyFn: (obj: any) => boolean,
      isRemoteValidFn: () => boolean
    ): boolean => {
      if (!isRemoteValidFn()) return false;
      if (!fs.existsSync(filePath)) return true;
      try {
        const stat = fs.statSync(filePath);
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (isLocalEmptyFn(parsed)) return true;
        return remoteUpdatedMs > stat.mtimeMs + 1000;
      } catch {
        return true;
      }
    };

    const writeAtomic = (filePath: string, obj: any) => {
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
      hydrated = true;
    };

    const isRemoteYbNonEmpty = (p: any): boolean => {
      if (!p || typeof p !== 'object') return false;
      const users = Array.isArray(p.users) ? p.users : [];
      const profiles = Array.isArray(p.profiles) ? p.profiles : [];
      const pubUsers = Array.isArray(p.publicUsers) ? p.publicUsers : [];
      return users.some((u: any) => u?.role === 'adjoint') || users.length > 1 || profiles.length > 0 || pubUsers.length > 0;
    };

    const remoteYb = remoteMap.get('youngboy');
    const ybFile = path.join(this.dataDir, 'youngboy.json');
    if (
      shouldRestoreFile(
        ybFile,
        remoteYb?.updatedMs || 0,
        (p) => {
          const users = Array.isArray(p?.users) ? p.users : [];
          const profiles = Array.isArray(p?.profiles) ? p.profiles : [];
          const pubUsers = Array.isArray(p?.publicUsers) ? p.publicUsers : [];
          return !users.some((u: any) => u?.role === 'adjoint') && profiles.length === 0 && pubUsers.length === 0;
        },
        () => isRemoteYbNonEmpty(remoteYb?.payload)
      )
    ) {
      writeAtomic(ybFile, remoteYb!.payload);
    } else if (!fs.existsSync(ybFile) || (() => {
      try {
        const parsed = JSON.parse(fs.readFileSync(ybFile, 'utf8'));
        return !(Array.isArray(parsed?.users) && parsed.users.some((u: any) => u?.role === 'adjoint'));
      } catch {
        return true;
      }
    })()) {
      // Relational fallback from yb_users / yb_profiles / yb_public_users
      const uRes = await this.pool.query<{ data: any }>(`SELECT data FROM yb_users ORDER BY id ASC`);
      const pRes = await this.pool.query<{ data: any }>(`SELECT data FROM yb_profiles ORDER BY id ASC`);
      const puRes = await this.pool.query<{ data: any }>(`SELECT data FROM yb_public_users`);
      const relUsers = uRes.rows.map((r) => r.data).filter((x) => x && typeof x === 'object');
      const relProfiles = pRes.rows.map((r) => r.data).filter((x) => x && typeof x === 'object');
      const relPubUsers = puRes.rows.map((r) => r.data).filter((x) => x && typeof x === 'object');
      if (relUsers.length > 1 || relUsers.some((u: any) => u.role === 'adjoint') || relProfiles.length > 0) {
        let cur: any = {};
        try {
          if (fs.existsSync(ybFile)) cur = JSON.parse(fs.readFileSync(ybFile, 'utf8'));
        } catch {
          cur = {};
        }
        const maxUid = relUsers.reduce((m, u) => Math.max(m, Number(u.id || 0)), 0);
        const maxPid = relProfiles.reduce((m, p) => Math.max(m, Number(p.id || 0)), 0);
        writeAtomic(ybFile, {
          schemaVersion: 2,
          migrationsApplied: ['v2_semi_public_3_tier'],
          nextUserId: Math.max(Number(cur.nextUserId || 1), maxUid + 1),
          nextProfileId: Math.max(Number(cur.nextProfileId || 1), maxPid + 1),
          nextHistoryId: Number(cur.nextHistoryId || 1),
          nextAuditId: Number(cur.nextAuditId || 1),
          users: relUsers.length ? relUsers : cur.users || [],
          profiles: relProfiles.length ? relProfiles : cur.profiles || [],
          history: Array.isArray(cur.history) ? cur.history : [],
          publicSettings: cur.publicSettings || {},
          publicUsers: relPubUsers.length ? relPubUsers : cur.publicUsers || [],
          auditLogs: Array.isArray(cur.auditLogs) ? cur.auditLogs : [],
        });
      }
    }

    const remoteStore = remoteMap.get('store');
    const storeFile = path.join(this.dataDir, 'store.json');
    if (
      shouldRestoreFile(
        storeFile,
        remoteStore?.updatedMs || 0,
        (s) => {
          const accs = Array.isArray(s?.accounts) ? s.accounts : [];
          const ops = Array.isArray(s?.operations) ? s.operations : [];
          return accs.length === 0 && ops.length === 0;
        },
        () => {
          const p = remoteStore?.payload;
          if (!p || typeof p !== 'object') return false;
          const accs = Array.isArray(p.accounts) ? p.accounts : [];
          const proxies = Array.isArray(p.proxy_pool) ? p.proxy_pool : [];
          const sessions = Array.isArray(p.sessions) ? p.sessions : [];
          return accs.length > 0 || proxies.length > 0 || sessions.length > 1;
        }
      )
    ) {
      writeAtomic(storeFile, remoteStore!.payload);
    } else if (!fs.existsSync(storeFile)) {
      const aRes = await this.pool.query<{ data: any }>(`SELECT data FROM yb_accounts ORDER BY created_at DESC LIMIT 500`);
      const relAccs = aRes.rows.map((r) => r.data).filter((x) => x && typeof x === 'object');
      if (relAccs.length > 0) {
        const maxAid = relAccs.reduce((m, a) => Math.max(m, Number(a.id || 0)), 0);
        writeAtomic(storeFile, {
          schema_version: 2,
          next_id: { session: 2, operation: 1, account: maxAid + 1, log: 1, proxy: 1 },
          accounts: relAccs,
        });
      }
    }

    const remoteProxies = remoteMap.get('proxies');
    const proxiesFile = path.join(this.dataDir, 'proxies.json');
    if (
      shouldRestoreFile(
        proxiesFile,
        remoteProxies?.updatedMs || 0,
        (arr) => !Array.isArray(arr) || arr.length === 0,
        () => Array.isArray(remoteProxies?.payload) && remoteProxies!.payload.length > 0
      )
    ) {
      writeAtomic(proxiesFile, remoteProxies!.payload);
    }

    const remoteSup = remoteMap.get('supervision');
    const supFile = path.join(this.dataDir, 'supervision.json');
    if (
      shouldRestoreFile(
        supFile,
        remoteSup?.updatedMs || 0,
        (s) => {
          const ev = Array.isArray(s?.connection_events) ? s.connection_events : [];
          const usage = s?.account_usage && typeof s.account_usage === 'object' ? Object.values(s.account_usage) : [];
          const hyst = Array.isArray(s?.hysteria_configs) ? s.hysteria_configs : [];
          const hasTraffic = usage.some((u: any) => Number(u?.totalBytes || 0) > 0);
          return ev.length === 0 && !hasTraffic && usage.length === 0 && hyst.length === 0 && !s?.udp_settings?.publicHost;
        },
        () => {
          const p = remoteSup?.payload;
          if (!p || typeof p !== 'object') return false;
          const ev = Array.isArray(p.connection_events) ? p.connection_events : [];
          const usage = p.account_usage && typeof p.account_usage === 'object' ? Object.values(p.account_usage) : [];
          const hyst = Array.isArray(p.hysteria_configs) ? p.hysteria_configs : [];
          return ev.length > 0 || usage.length > 0 || hyst.length > 0 || Boolean(p.udp_settings?.publicHost);
        }
      )
    ) {
      writeAtomic(supFile, remoteSup!.payload);
    }
    return hydrated;
  }

  scheduleStoreSync(storeData: Record<string, any>): void {
    if (!this.isConnected()) return;
    this.pendingStoreData = JSON.parse(JSON.stringify(storeData));
    if (this.syncTimerStore) clearTimeout(this.syncTimerStore);
    this.syncTimerStore = setTimeout(() => {
      this.syncTimerStore = null;
      const snap = this.pendingStoreData;
      this.pendingStoreData = null;
      if (snap) {
        this.enqueue(() => this.persistStoreSnapshot(snap));
      }
    }, 250);
    this.syncTimerStore.unref();
  }

  scheduleYbSync(ybData: Record<string, any>): void {
    if (!this.isConnected()) return;
    this.pendingYbData = JSON.parse(JSON.stringify(ybData));
    if (this.syncTimerYb) clearTimeout(this.syncTimerYb);
    this.syncTimerYb = setTimeout(() => {
      this.syncTimerYb = null;
      const snap = this.pendingYbData;
      this.pendingYbData = null;
      if (snap) {
        this.enqueue(() => this.persistYbSnapshot(snap));
      }
    }, 250);
    this.syncTimerYb.unref();
  }

  scheduleSupervisionSync(supData: Record<string, any>): void {
    if (!this.isConnected()) return;
    this.pendingSupData = JSON.parse(JSON.stringify(supData));
    if (this.syncTimerSup) clearTimeout(this.syncTimerSup);
    this.syncTimerSup = setTimeout(() => {
      this.syncTimerSup = null;
      const snap = this.pendingSupData;
      this.pendingSupData = null;
      if (snap) {
        this.enqueue(() => this.persistSupervisionSnapshot(snap));
      }
    }, 400);
    this.syncTimerSup.unref();
  }

  async syncAllNow(
    storeData: Record<string, any>,
    ybData: Record<string, any>,
    supData?: Record<string, any>
  ): Promise<boolean> {
    if (!this.isConnected()) return false;
    if (this.syncTimerStore) {
      clearTimeout(this.syncTimerStore);
      this.syncTimerStore = null;
    }
    if (this.syncTimerYb) {
      clearTimeout(this.syncTimerYb);
      this.syncTimerYb = null;
    }
    if (this.syncTimerSup) {
      clearTimeout(this.syncTimerSup);
      this.syncTimerSup = null;
    }
    this.pendingStoreData = null;
    this.pendingYbData = null;
    this.pendingSupData = null;

    const sSnap = JSON.parse(JSON.stringify(storeData));
    const ySnap = JSON.parse(JSON.stringify(ybData));
    const supSnap = supData ? JSON.parse(JSON.stringify(supData)) : null;
    await this.enqueue(async () => {
      await this.persistRuntimeKey();
      await this.persistStoreSnapshot(sSnap);
      await this.persistYbSnapshot(ySnap);
      if (supSnap) await this.persistSupervisionSnapshot(supSnap);
    });
    return !this.lastError;
  }

  async flushPending(): Promise<void> {
    if (this.syncTimerStore) {
      clearTimeout(this.syncTimerStore);
      this.syncTimerStore = null;
    }
    if (this.syncTimerYb) {
      clearTimeout(this.syncTimerYb);
      this.syncTimerYb = null;
    }
    if (this.syncTimerSup) {
      clearTimeout(this.syncTimerSup);
      this.syncTimerSup = null;
    }
    const sSnap = this.pendingStoreData;
    const ySnap = this.pendingYbData;
    const supSnap = this.pendingSupData;
    this.pendingStoreData = null;
    this.pendingYbData = null;
    this.pendingSupData = null;
    if (sSnap) {
      this.enqueue(() => this.persistStoreSnapshot(sSnap));
    }
    if (ySnap) {
      this.enqueue(() => this.persistYbSnapshot(ySnap));
    }
    if (supSnap) {
      this.enqueue(() => this.persistSupervisionSnapshot(supSnap));
    }
    await this.syncChain;
  }

  private enqueue(fn: () => Promise<void>): Promise<void> {
    this.syncChain = this.syncChain
      .then(fn)
      .then(() => {
        this.lastSyncAt = Date.now();
        this.lastError = '';
      })
      .catch((err: any) => {
        this.lastError = err?.message || String(err);
        this.log('WARNING', `Synchronisation PostgreSQL échouée : ${this.lastError}`);
      });
    return this.syncChain;
  }

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool) throw new Error('PostgreSQL non connecté');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  private async persistRuntimeKey(): Promise<void> {
    if (!this.pool) return;
    const keyFile = path.join(this.dataDir, '.runtime_key');
    if (fs.existsSync(keyFile)) {
      const key = fs.readFileSync(keyFile, 'utf8').trim();
      if (key) {
        await this.pool.query(
          `INSERT INTO yb_kv_state (key, payload, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
          ['runtime_key', JSON.stringify({ key })]
        );
      }
    }
    const supSecretFile = path.join(this.dataDir, '.supervision_secret');
    if (fs.existsSync(supSecretFile)) {
      const secret = fs.readFileSync(supSecretFile, 'utf8').trim();
      if (secret) {
        await this.pool.query(
          `INSERT INTO yb_kv_state (key, payload, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
          ['supervision_secret', JSON.stringify({ secret })]
        );
      }
    }
  }

  private async persistStoreSnapshot(storeData: Record<string, any>): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO yb_kv_state (key, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        ['store', JSON.stringify(storeData)]
      );

      const accounts = Array.isArray(storeData.accounts) ? storeData.accounts : [];
      const accIds: number[] = [];
      for (const acc of accounts) {
        const id = toIntOrNull(acc?.id);
        if (id == null) continue;
        accIds.push(id);
        await client.query(
          `INSERT INTO yb_accounts (
             id, owner_id, owner_name, owner_role, telegram_chat_id,
             full_username, server_address, server_name, port,
             expires_at_ms, created_at, data, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET
             owner_id = EXCLUDED.owner_id,
             owner_name = EXCLUDED.owner_name,
             owner_role = EXCLUDED.owner_role,
             telegram_chat_id = EXCLUDED.telegram_chat_id,
             full_username = EXCLUDED.full_username,
             server_address = EXCLUDED.server_address,
             server_name = EXCLUDED.server_name,
             port = EXCLUDED.port,
             expires_at_ms = EXCLUDED.expires_at_ms,
             created_at = EXCLUDED.created_at,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [
            id,
            toIntOrNull(acc.owner_id),
            String(acc.owner_name || ''),
            String(acc.owner_role || 'admin'),
            String(acc.telegram_chat_id || ''),
            String(acc.full_username || acc.username || ''),
            String(acc.server_address || ''),
            String(acc.server_name || ''),
            String(acc.port || ''),
            toBigIntOrNull(acc.expires_at_ms),
            toBigIntOrNull(acc.created_at),
            JSON.stringify(acc),
          ]
        );
      }
      if (accIds.length) {
        await client.query(`DELETE FROM yb_accounts WHERE id <> ALL($1::int[])`, [accIds]);
      } else {
        await client.query(`DELETE FROM yb_accounts`);
      }
    });
  }

  private async persistYbSnapshot(ybData: Record<string, any>): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO yb_kv_state (key, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        ['youngboy', JSON.stringify(ybData)]
      );

      // Users
      const users = Array.isArray(ybData.users) ? ybData.users : [];
      const userIds: number[] = [];
      for (const u of users) {
        const id = toIntOrNull(u?.id);
        if (id == null) continue;
        userIds.push(id);
        await client.query(
          `INSERT INTO yb_users (
             id, username, role, active, telegram_chat_id,
             max_daily_creations, max_active_configs, creations_today, total_creations,
             created_at, data, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, to_timestamp($10 / 1000.0), $11::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET
             username = EXCLUDED.username,
             role = EXCLUDED.role,
             active = EXCLUDED.active,
             telegram_chat_id = EXCLUDED.telegram_chat_id,
             max_daily_creations = EXCLUDED.max_daily_creations,
             max_active_configs = EXCLUDED.max_active_configs,
             creations_today = EXCLUDED.creations_today,
             total_creations = EXCLUDED.total_creations,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [
            id,
            String(u.username || ''),
            String(u.role || 'public'),
            u.active !== false,
            String(u.telegramChatId || ''),
            toIntOrNull(u.maxDailyCreations),
            toIntOrNull(u.maxActiveConfigs),
            toIntOrNull(u.creationsToday) ?? 0,
            toIntOrNull(u.totalCreations) ?? 0,
            Number(u.createdAt || Date.now()),
            JSON.stringify(u),
          ]
        );
      }
      if (userIds.length) {
        await client.query(`DELETE FROM yb_users WHERE id <> ALL($1::int[])`, [userIds]);
      } else {
        await client.query(`DELETE FROM yb_users`);
      }

      // Profiles (.npvs & .dark)
      const profiles = Array.isArray(ybData.profiles) ? ybData.profiles : [];
      const profileIds: number[] = [];
      for (const p of profiles) {
        const id = toIntOrNull(p?.id);
        if (id == null) continue;
        profileIds.push(id);
        await client.query(
          `INSERT INTO yb_profiles (
             id, owner_id, owner_name, label, app, sshhost, port, sshuser,
             distribution, source_account_id, created_ms, expires_ms, data, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET
             owner_id = EXCLUDED.owner_id,
             owner_name = EXCLUDED.owner_name,
             label = EXCLUDED.label,
             app = EXCLUDED.app,
             sshhost = EXCLUDED.sshhost,
             port = EXCLUDED.port,
             sshuser = EXCLUDED.sshuser,
             distribution = EXCLUDED.distribution,
             source_account_id = EXCLUDED.source_account_id,
             created_ms = EXCLUDED.created_ms,
             expires_ms = EXCLUDED.expires_ms,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [
            id,
            toIntOrNull(p.ownerId) ?? 0,
            String(p.ownerName || ''),
            String(p.label || ''),
            String(p.app || 'npvs'),
            String(p.sshhost || ''),
            toIntOrNull(p.port) ?? 80,
            String(p.sshuser || ''),
            String(p.distribution || ''),
            toIntOrNull(p.sourceAccountId),
            toBigIntOrNull(p.created) ?? Date.now(),
            toBigIntOrNull(p.expires) ?? Date.now(),
            JSON.stringify(p),
          ]
        );
      }
      if (profileIds.length) {
        await client.query(`DELETE FROM yb_profiles WHERE id <> ALL($1::int[])`, [profileIds]);
      } else {
        await client.query(`DELETE FROM yb_profiles`);
      }

      // Public Telegram users
      const pubUsers = Array.isArray(ybData.publicUsers) ? ybData.publicUsers : [];
      const pubIds: string[] = [];
      for (const pu of pubUsers) {
        const chatId = String(pu?.chatId || '').trim();
        if (!chatId) continue;
        pubIds.push(chatId);
        await client.query(
          `INSERT INTO yb_public_users (
             chat_id, username, first_name, web_user_id, suspended,
             creations_today, total_creations, data, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW())
           ON CONFLICT (chat_id) DO UPDATE SET
             username = EXCLUDED.username,
             first_name = EXCLUDED.first_name,
             web_user_id = EXCLUDED.web_user_id,
             suspended = EXCLUDED.suspended,
             creations_today = EXCLUDED.creations_today,
             total_creations = EXCLUDED.total_creations,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [
            chatId,
            String(pu.username || ''),
            String(pu.firstName || ''),
            toIntOrNull(pu.webUserId),
            Boolean(pu.suspended),
            toIntOrNull(pu.creationsToday) ?? 0,
            toIntOrNull(pu.totalCreations) ?? 0,
            JSON.stringify(pu),
          ]
        );
      }
      if (pubIds.length) {
        await client.query(`DELETE FROM yb_public_users WHERE chat_id <> ALL($1::text[])`, [pubIds]);
      } else {
        await client.query(`DELETE FROM yb_public_users`);
      }

      // History
      const history = Array.isArray(ybData.history) ? ybData.history : [];
      const histIds: number[] = [];
      for (const h of history) {
        const id = toIntOrNull(h?.id);
        if (id == null) continue;
        histIds.push(id);
        await client.query(
          `INSERT INTO yb_history (id, owner_id, owner_name, action, label, app, detail, ts, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
           ON CONFLICT (id) DO UPDATE SET
             detail = EXCLUDED.detail,
             updated_at = NOW()`,
          [
            id,
            toIntOrNull(h.ownerId) ?? 0,
            String(h.ownerName || ''),
            String(h.action || 'created'),
            String(h.label || ''),
            String(h.app || ''),
            String(h.detail || ''),
            toBigIntOrNull(h.ts) ?? Date.now(),
          ]
        );
      }
      if (histIds.length) {
        await client.query(`DELETE FROM yb_history WHERE id <> ALL($1::int[])`, [histIds]);
      } else {
        await client.query(`DELETE FROM yb_history`);
      }

      // Audit logs
      const audits = Array.isArray(ybData.auditLogs) ? ybData.auditLogs : [];
      const auditIds: number[] = [];
      for (const a of audits) {
        const id = toIntOrNull(a?.id);
        if (id == null) continue;
        auditIds.push(id);
        await client.query(
          `INSERT INTO yb_audit_logs (id, actor_id, actor_name, action, target, detail, ts, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
           ON CONFLICT (id) DO NOTHING`,
          [
            id,
            toIntOrNull(a.actorId),
            String(a.actorName || ''),
            String(a.action || ''),
            String(a.target || ''),
            String(a.detail || ''),
            toBigIntOrNull(a.ts) ?? Date.now(),
          ]
        );
      }
      if (auditIds.length) {
        await client.query(`DELETE FROM yb_audit_logs WHERE id <> ALL($1::int[])`, [auditIds]);
      } else {
        await client.query(`DELETE FROM yb_audit_logs`);
      }
    });
  }

  private async persistSupervisionSnapshot(supData: Record<string, any>): Promise<void> {
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO yb_kv_state (key, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        ['supervision', JSON.stringify(supData)]
      );

      // Servers
      const servers = Array.isArray(supData.servers) ? supData.servers : [];
      const srvIds: string[] = [];
      for (const srv of servers) {
        const sid = String(srv?.serverId || '').trim();
        if (!sid) continue;
        srvIds.push(sid);
        await client.query(
          `INSERT INTO servers (
             server_id, name, host, region, authorized, last_seen_at, last_seq,
             active_sessions_count, online_users_count, status, data, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, NOW())
           ON CONFLICT (server_id) DO UPDATE SET
             name = EXCLUDED.name,
             host = EXCLUDED.host,
             region = EXCLUDED.region,
             authorized = EXCLUDED.authorized,
             last_seen_at = EXCLUDED.last_seen_at,
             last_seq = EXCLUDED.last_seq,
             active_sessions_count = EXCLUDED.active_sessions_count,
             online_users_count = EXCLUDED.online_users_count,
             status = EXCLUDED.status,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [
            sid,
            String(srv.name || sid),
            String(srv.host || ''),
            String(srv.region || ''),
            srv.authorized !== false,
            toBigIntOrNull(srv.lastSeenAt),
            toIntOrNull(srv.lastSeq) ?? 0,
            toIntOrNull(srv.activeSessionsCount) ?? 0,
            toIntOrNull(srv.onlineUsersCount) ?? 0,
            String(srv.status || 'HORS LIGNE'),
            JSON.stringify(srv),
          ]
        );
      }
      if (srvIds.length) {
        await client.query(`DELETE FROM servers WHERE server_id <> ALL($1::text[])`, [srvIds]);
      }

      // Active sessions
      const sessions = Array.isArray(supData.active_sessions) ? supData.active_sessions : [];
      const sessKeys: string[] = [];
      for (const s of sessions) {
        const key = String(s?.key || '').trim();
        if (!key) continue;
        sessKeys.push(key);
        await client.query(
          `INSERT INTO active_sessions (
             session_key, session_id, server_id, server_host, ssh_username,
             remote_ip, started_at, last_seen_at, rx_bytes, tx_bytes, source, uncertain, seq, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
           ON CONFLICT (session_key) DO UPDATE SET
             remote_ip = EXCLUDED.remote_ip,
             last_seen_at = EXCLUDED.last_seen_at,
             rx_bytes = EXCLUDED.rx_bytes,
             tx_bytes = EXCLUDED.tx_bytes,
             uncertain = EXCLUDED.uncertain,
             seq = EXCLUDED.seq,
             updated_at = NOW()`,
          [
            key,
            String(s.sessionId || ''),
            String(s.serverId || ''),
            String(s.serverHost || ''),
            String(s.sshUsername || ''),
            String(s.remoteIp || ''),
            toBigIntOrNull(s.startedAt) ?? Math.floor(Date.now() / 1000),
            toBigIntOrNull(s.lastSeenAt) ?? Math.floor(Date.now() / 1000),
            toBigIntOrNull(s.rxBytes) ?? 0,
            toBigIntOrNull(s.txBytes) ?? 0,
            String(s.source || 'udp'),
            Boolean(s.uncertain),
            toIntOrNull(s.seq) ?? 0,
          ]
        );
      }
      if (sessKeys.length) {
        await client.query(`DELETE FROM active_sessions WHERE session_key <> ALL($1::text[])`, [sessKeys]);
      } else {
        await client.query(`DELETE FROM active_sessions`);
      }

      // Reseller accounts
      const resellers = Array.isArray(supData.reseller_accounts) ? supData.reseller_accounts : [];
      const resIds: number[] = [];
      for (const r of resellers) {
        const uid = toIntOrNull(r?.userId);
        if (uid == null) continue;
        resIds.push(uid);
        await client.query(
          `INSERT INTO reseller_accounts (user_id, username, role, telegram_chat_id, active, accounts_managed, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             username = EXCLUDED.username,
             role = EXCLUDED.role,
             telegram_chat_id = EXCLUDED.telegram_chat_id,
             active = EXCLUDED.active,
             accounts_managed = EXCLUDED.accounts_managed,
             updated_at = NOW()`,
          [
            uid,
            String(r.username || ''),
            String(r.role || 'adjoint'),
            String(r.telegramChatId || ''),
            r.active !== false,
            toIntOrNull(r.accountsManaged) ?? 0,
          ]
        );
      }
      if (resIds.length) {
        await client.query(`DELETE FROM reseller_accounts WHERE user_id <> ALL($1::int[])`, [resIds]);
      } else {
        await client.query(`DELETE FROM reseller_accounts`);
      }

      // Account usage & mirrored users status table
      const usageMap = supData.account_usage && typeof supData.account_usage === 'object' ? supData.account_usage : {};
      const usageKeys: string[] = [];
      const activeUsernames = new Set(sessions.map((s: any) => String(s?.sshUsername || '')));
      for (const u of Object.values(usageMap) as any[]) {
        const uname = String(u?.sshUsername || '').trim();
        if (!uname) continue;
        usageKeys.push(uname);
        await client.query(
          `INSERT INTO account_usage (
             ssh_username, owner_id, owner_name, owner_role, telegram_chat_id, server_address,
             rx_bytes, tx_bytes, total_bytes, bandwidth_limit_bytes, blocked, blocked_reason,
             blocked_at, last_connected_at, last_disconnected_at, last_activity_at, last_remote_ip, last_server_id, data, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb, NOW())
           ON CONFLICT (ssh_username) DO UPDATE SET
             owner_id = EXCLUDED.owner_id,
             owner_name = EXCLUDED.owner_name,
             owner_role = EXCLUDED.owner_role,
             telegram_chat_id = EXCLUDED.telegram_chat_id,
             server_address = EXCLUDED.server_address,
             rx_bytes = EXCLUDED.rx_bytes,
             tx_bytes = EXCLUDED.tx_bytes,
             total_bytes = EXCLUDED.total_bytes,
             bandwidth_limit_bytes = EXCLUDED.bandwidth_limit_bytes,
             blocked = EXCLUDED.blocked,
             blocked_reason = EXCLUDED.blocked_reason,
             blocked_at = EXCLUDED.blocked_at,
             last_connected_at = EXCLUDED.last_connected_at,
             last_disconnected_at = EXCLUDED.last_disconnected_at,
             last_activity_at = EXCLUDED.last_activity_at,
             last_remote_ip = EXCLUDED.last_remote_ip,
             last_server_id = EXCLUDED.last_server_id,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [
            uname,
            toIntOrNull(u.ownerId),
            String(u.ownerName || ''),
            String(u.ownerRole || 'admin'),
            String(u.telegramChatId || ''),
            String(u.serverAddress || ''),
            toBigIntOrNull(u.rxBytes) ?? 0,
            toBigIntOrNull(u.txBytes) ?? 0,
            toBigIntOrNull(u.totalBytes) ?? 0,
            toBigIntOrNull(u.bandwidthLimitBytes) ?? 0,
            Boolean(u.blocked),
            String(u.blockedReason || ''),
            toBigIntOrNull(u.blockedAt),
            toBigIntOrNull(u.lastConnectedAt),
            toBigIntOrNull(u.lastDisconnectedAt),
            toBigIntOrNull(u.lastActivityAt),
            String(u.lastRemoteIp || ''),
            String(u.lastServerId || ''),
            JSON.stringify(u),
          ]
        );

        const onlineStatus = activeUsernames.has(uname) ? 'CONNECTÉ' : 'DÉCONNECTÉ';
        await client.query(
          `INSERT INTO supervised_users (ssh_username, owner_id, owner_name, owner_role, server_address, status, blocked, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
           ON CONFLICT (ssh_username) DO UPDATE SET
             owner_id = EXCLUDED.owner_id,
             owner_name = EXCLUDED.owner_name,
             owner_role = EXCLUDED.owner_role,
             server_address = EXCLUDED.server_address,
             status = EXCLUDED.status,
             blocked = EXCLUDED.blocked,
             updated_at = NOW()`,
          [
            uname,
            toIntOrNull(u.ownerId),
            String(u.ownerName || ''),
            String(u.ownerRole || 'admin'),
            String(u.serverAddress || ''),
            onlineStatus,
            Boolean(u.blocked),
          ]
        );
      }

      // Connection events (sync recent 250)
      const events = (Array.isArray(supData.connection_events) ? supData.connection_events : []).slice(0, 250);
      for (const ev of events) {
        const eid = String(ev?.id || '').trim();
        if (!eid) continue;
        const evType = String(ev.type || 'heartbeat');
        await client.query(
          `INSERT INTO connection_events (
             id, event_id, seq, type, event_type, server_id, ssh_username, session_id, remote_ip,
             rx_bytes, tx_bytes, source, detail, ts, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
           ON CONFLICT (id) DO NOTHING`,
          [
            eid,
            String(ev.eventId || ''),
            toIntOrNull(ev.seq) ?? 0,
            evType,
            evType,
            String(ev.serverId || ''),
            String(ev.sshUsername || ''),
            String(ev.sessionId || ''),
            String(ev.remoteIp || ''),
            toBigIntOrNull(ev.rxBytes) ?? 0,
            toBigIntOrNull(ev.txBytes) ?? 0,
            String(ev.source || 'udp'),
            String(ev.detail || ''),
            toBigIntOrNull(ev.ts) ?? Math.floor(Date.now() / 1000),
          ]
        );
      }

      // Hysteria configs
      const hysterias = Array.isArray(supData.hysteria_configs) ? supData.hysteria_configs : [];
      const hIds: string[] = [];
      for (const h of hysterias) {
        const hid = String(h?.id || '').trim();
        if (!hid) continue;
        hIds.push(hid);
        await client.query(
          `INSERT INTO hysteria_configs (
             id, name, version, server_host, port, port_hopping, owner_id, owner_name, owner_role,
             uri, data, created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, NOW())
           ON CONFLICT (id) DO UPDATE SET
             uri = EXCLUDED.uri,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [
            hid,
            String(h.name || ''),
            String(h.version || 'v2'),
            String(h.serverHost || ''),
            toIntOrNull(h.port) ?? 443,
            String(h.portHopping || ''),
            toIntOrNull(h.ownerId),
            String(h.ownerName || ''),
            String(h.ownerRole || 'admin'),
            String(h.uri || ''),
            JSON.stringify(h),
            toBigIntOrNull(h.createdAt) ?? Math.floor(Date.now() / 1000),
          ]
        );
      }
      if (hIds.length) {
        await client.query(`DELETE FROM hysteria_configs WHERE id <> ALL($1::text[])`, [hIds]);
      } else {
        await client.query(`DELETE FROM hysteria_configs`);
      }
      void usageKeys;
    });
  }

  async closePool(): Promise<void> {
    if (this.pool) {
      await this.pool.end().catch(() => {});
      this.pool = null;
    }
  }
}
