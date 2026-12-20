export type QuotaPeriod = 'total' | 'daily' | 'monthly';

export interface DailyUsageEntry {
  rx: number;
  tx: number;
}

export interface SessionUsageHistoryItem {
  sessionId: string;
  startedAt: number;
  endedAt: number;
  rx: number;
  tx: number;
  host: string;
  platform: string;
  engine: string;
  remoteIp: string;
}

export interface SessionCounterState {
  rx: number;
  tx: number;
  seq: number;
  updatedAt: number;
}

export interface UsageMutableFields {
  sshUsername: string;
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
  bandwidthLimitBytes: number;
  quotaPeriod?: QuotaPeriod;
  lastQuotaAlertPct?: number;
  lastQuotaAlertPeriodKey?: string;
  lastHourlyAlertKey?: string;
  blocked: boolean;
  blockedReason: string;
  blockedAt: number | null;
}

export const MAX_DELTA_STEP_BYTES = 50 * 1024 * 1024 * 1024; // 50 Go
export const MAX_DAILY_DAYS = 400;
export const MAX_MONTHLY_MONTHS = 36;
export const MAX_HOURLY_BUCKETS = 48;
export const MAX_SESSIONS_HISTORY = 100;
export const COUNTER_PURGE_SEC = 48 * 3600;

export function getUsageTimeZone(overrideTz?: string): string {
  const candidate = String(overrideTz || process.env.USAGE_TIMEZONE || 'UTC').trim() || 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function getHourlyAlertThresholdBytes(): number {
  const raw = process.env.USAGE_HOURLY_ALERT_GB;
  if (raw === undefined || raw === '') return 10 * 1024 * 1024 * 1024; // 10 Go par heure par défaut
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 1024 * 1024 * 1024);
}

export function getPeriodKeys(
  tsSec: number,
  timeZone?: string
): { dayKey: string; monthKey: string; hourKey: string } {
  const tz = getUsageTimeZone(timeZone);
  const ms = (Number.isFinite(tsSec) && tsSec > 0 ? tsSec : Math.floor(Date.now() / 1000)) * 1000;
  const date = new Date(ms);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = map.year || String(date.getUTCFullYear());
  const month = map.month || String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = map.day || String(date.getUTCDate()).padStart(2, '0');
  const rawHour = map.hour || String(date.getUTCHours()).padStart(2, '0');
  const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');

  const dayKey = `${year}-${month}-${day}`;
  const monthKey = `${year}-${month}`;
  const hourKey = `${dayKey}T${hour}`;
  return { dayKey, monthKey, hourKey };
}

export function formatFrenchBytes(bytes: number): string {
  const v = Math.max(0, Number(bytes || 0));
  if (!Number.isFinite(v) || v < 1024) return `${Math.round(Number.isFinite(v) ? v : 0)} o`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1).replace('.', ',')} Ko`;
  if (v < 1024 * 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(2).replace('.', ',')} Mo`;
  if (v < 1024 * 1024 * 1024 * 1024) return `${(v / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} Go`;
  return `${(v / (1024 * 1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} To`;
}

export function buildUsageProgressBar(pct: number | null, width = 10): string {
  if (pct == null || !Number.isFinite(pct)) return 'Illimité';
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const filled = Math.max(0, Math.min(width, Math.round((clamped / 100) * width)));
  return `${'▓'.repeat(filled)}${'░'.repeat(width - filled)} ${clamped} %`;
}

export function escapeCsvCell(value: unknown): string {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export interface AccumulateDeltaResult {
  accepted: boolean;
  ignoredReason?: 'stale_seq' | 'duplicate_counters' | 'outlier_over_50gb';
  dRx: number;
  dTx: number;
  nextCounter: SessionCounterState | undefined;
}

/**
 * Algorithme idempotent et tolérant aux pertes UDP :
 * - Si paquet ancien / dupliqué (seq <= last.seq) : ignorer sans régression
 * - Si première vue : delta = rx, tx
 * - Si rx >= last.rx : delta = rx - last.rx
 * - Si rx < last.rx : compteur reparti à 0 (redémarrage app) -> delta = rx
 * - Si delta > 50 Go d'un coup : rejeter comme valeur aberrante
 */
export function accumulateSessionDelta(
  lastCounter: SessionCounterState | undefined,
  input: { rx: number; tx: number; seq: number; tsSec: number }
): AccumulateDeltaResult {
  const rx = Math.max(0, Math.floor(Number(input.rx || 0)));
  const tx = Math.max(0, Math.floor(Number(input.tx || 0)));
  const seq = Math.max(0, Math.floor(Number(input.seq || 0)));
  const tsSec = Math.max(0, Math.floor(Number(input.tsSec || 0))) || Math.floor(Date.now() / 1000);

  if (lastCounter && seq > 0 && lastCounter.seq > 0 && seq <= lastCounter.seq) {
    return {
      accepted: false,
      ignoredReason: 'stale_seq',
      dRx: 0,
      dTx: 0,
      nextCounter: lastCounter,
    };
  }

  if (lastCounter && seq === 0 && lastCounter.seq === 0 && rx === lastCounter.rx && tx === lastCounter.tx) {
    return {
      accepted: true,
      ignoredReason: 'duplicate_counters',
      dRx: 0,
      dTx: 0,
      nextCounter: {
        rx: lastCounter.rx,
        tx: lastCounter.tx,
        seq: 0,
        updatedAt: Math.max(lastCounter.updatedAt, tsSec),
      },
    };
  }

  const dRx = !lastCounter ? rx : rx >= lastCounter.rx ? rx - lastCounter.rx : rx;
  const dTx = !lastCounter ? tx : tx >= lastCounter.tx ? tx - lastCounter.tx : tx;

  if (dRx > MAX_DELTA_STEP_BYTES || dTx > MAX_DELTA_STEP_BYTES) {
    return {
      accepted: false,
      ignoredReason: 'outlier_over_50gb',
      dRx,
      dTx,
      nextCounter: lastCounter,
    };
  }

  return {
    accepted: true,
    dRx,
    dTx,
    nextCounter: {
      rx,
      tx,
      seq: seq > 0 ? seq : lastCounter?.seq || 0,
      updatedAt: tsSec,
    },
  };
}

export function ensureUsageShape<T extends UsageMutableFields>(record: T, fallbackSinceSec?: number): T {
  const rx = Math.max(0, Math.floor(Number(record.totalRx ?? record.rxBytes ?? 0)));
  const tx = Math.max(0, Math.floor(Number(record.totalTx ?? record.txBytes ?? 0)));
  record.rxBytes = rx;
  record.txBytes = tx;
  record.totalRx = rx;
  record.totalTx = tx;
  record.totalBytes = rx + tx;
  if (!record.since || !Number.isFinite(record.since) || record.since <= 0) {
    record.since = fallbackSinceSec || Math.floor(Date.now() / 1000);
  }
  if (!record.daily || typeof record.daily !== 'object') record.daily = {};
  if (!record.monthly || typeof record.monthly !== 'object') record.monthly = {};
  if (!record.hourly || typeof record.hourly !== 'object') record.hourly = {};
  if (!Array.isArray(record.sessions)) record.sessions = [];
  if (record.quotaPeriod !== 'daily' && record.quotaPeriod !== 'monthly') {
    record.quotaPeriod = 'total';
  }
  if (typeof record.lastQuotaAlertPct !== 'number' || !Number.isFinite(record.lastQuotaAlertPct)) {
    record.lastQuotaAlertPct = 0;
  }
  if (typeof record.lastQuotaAlertPeriodKey !== 'string') {
    record.lastQuotaAlertPeriodKey = '';
  }
  if (typeof record.lastHourlyAlertKey !== 'string') {
    record.lastHourlyAlertKey = '';
  }
  return record;
}

function trimBucketMap(map: Record<string, DailyUsageEntry>, maxKeys: number): void {
  const keys = Object.keys(map).sort();
  if (keys.length <= maxKeys) return;
  const toDelete = keys.slice(0, keys.length - maxKeys);
  for (const k of toDelete) {
    delete map[k];
  }
}

export function applyUsageDeltaToRecord(
  record: UsageMutableFields,
  opts: {
    dRx: number;
    dTx: number;
    tsSec: number;
    timeZone?: string;
    sessionId?: string;
    host?: string;
    platform?: string;
    engine?: string;
    remoteIp?: string;
    startedAt?: number;
  }
): void {
  ensureUsageShape(record, opts.tsSec);
  const dRx = Math.max(0, Math.floor(Number(opts.dRx || 0)));
  const dTx = Math.max(0, Math.floor(Number(opts.dTx || 0)));

  record.rxBytes += dRx;
  record.txBytes += dTx;
  record.totalRx = record.rxBytes;
  record.totalTx = record.txBytes;
  record.totalBytes = record.rxBytes + record.txBytes;

  const { dayKey, monthKey, hourKey } = getPeriodKeys(opts.tsSec, opts.timeZone);
  if (dRx > 0 || dTx > 0) {
    const dayEntry = record.daily![dayKey] || { rx: 0, tx: 0 };
    dayEntry.rx += dRx;
    dayEntry.tx += dTx;
    record.daily![dayKey] = dayEntry;
    trimBucketMap(record.daily!, MAX_DAILY_DAYS);

    const monthEntry = record.monthly![monthKey] || { rx: 0, tx: 0 };
    monthEntry.rx += dRx;
    monthEntry.tx += dTx;
    record.monthly![monthKey] = monthEntry;
    trimBucketMap(record.monthly!, MAX_MONTHLY_MONTHS);

    const hourEntry = record.hourly![hourKey] || { rx: 0, tx: 0 };
    hourEntry.rx += dRx;
    hourEntry.tx += dTx;
    record.hourly![hourKey] = hourEntry;
    trimBucketMap(record.hourly!, MAX_HOURLY_BUCKETS);
  }

  const sid = String(opts.sessionId || '').trim();
  if (sid) {
    const sessions = record.sessions!;
    let item = sessions.find((s) => s.sessionId === sid);
    if (!item) {
      item = {
        sessionId: sid,
        startedAt: opts.startedAt || opts.tsSec,
        endedAt: opts.tsSec,
        rx: 0,
        tx: 0,
        host: String(opts.host || ''),
        platform: String(opts.platform || ''),
        engine: String(opts.engine || ''),
        remoteIp: String(opts.remoteIp || ''),
      };
      sessions.unshift(item);
    }
    item.rx += dRx;
    item.tx += dTx;
    item.endedAt = Math.max(item.endedAt || 0, opts.tsSec);
    if (opts.host) item.host = String(opts.host);
    if (opts.platform) item.platform = String(opts.platform);
    if (opts.engine) item.engine = String(opts.engine);
    if (opts.remoteIp) item.remoteIp = String(opts.remoteIp);
    sessions.sort((a, b) => (b.endedAt || b.startedAt) - (a.endedAt || a.startedAt));
    if (sessions.length > MAX_SESSIONS_HISTORY) {
      record.sessions = sessions.slice(0, MAX_SESSIONS_HISTORY);
    }
  }
}

export function purgeExpiredSessionCounters(
  countersByUser: Record<string, Record<string, SessionCounterState>>,
  nowSec: number,
  maxAgeSec = COUNTER_PURGE_SEC
): number {
  let removed = 0;
  for (const [uname, bySess] of Object.entries(countersByUser)) {
    if (!bySess || typeof bySess !== 'object') {
      delete countersByUser[uname];
      continue;
    }
    for (const [sid, st] of Object.entries(bySess)) {
      if (!st || nowSec - Number(st.updatedAt || 0) > maxAgeSec) {
        delete bySess[sid];
        removed += 1;
      }
    }
    if (Object.keys(bySess).length === 0) {
      delete countersByUser[uname];
    }
  }
  return removed;
}

export function getPeriodUsageSnapshot(
  record: UsageMutableFields,
  nowSec: number,
  timeZone?: string
): {
  totalRx: number;
  totalTx: number;
  totalBytes: number;
  todayRx: number;
  todayTx: number;
  todayBytes: number;
  monthRx: number;
  monthTx: number;
  monthBytes: number;
  periodBytes: number;
  periodKey: string;
  quotaBytes: number;
  quotaPeriod: QuotaPeriod;
  quotaPct: number | null;
} {
  ensureUsageShape(record, nowSec);
  const { dayKey, monthKey } = getPeriodKeys(nowSec, timeZone);
  const today = record.daily?.[dayKey] || { rx: 0, tx: 0 };
  const month = record.monthly?.[monthKey] || { rx: 0, tx: 0 };
  const totalRx = record.rxBytes;
  const totalTx = record.txBytes;
  const totalBytes = record.totalBytes;
  const todayBytes = today.rx + today.tx;
  const monthBytes = month.rx + month.tx;
  const quotaPeriod: QuotaPeriod = record.quotaPeriod || 'total';
  const quotaBytes = Math.max(0, Number(record.bandwidthLimitBytes || 0));

  const periodBytes =
    quotaPeriod === 'daily' ? todayBytes : quotaPeriod === 'monthly' ? monthBytes : totalBytes;
  const periodKey =
    quotaPeriod === 'daily' ? dayKey : quotaPeriod === 'monthly' ? monthKey : 'total';
  const quotaPct =
    quotaBytes > 0 ? Math.round((periodBytes / quotaBytes) * 1000) / 10 : null;

  return {
    totalRx,
    totalTx,
    totalBytes,
    todayRx: today.rx,
    todayTx: today.tx,
    todayBytes,
    monthRx: month.rx,
    monthTx: month.tx,
    monthBytes,
    periodBytes,
    periodKey,
    quotaBytes,
    quotaPeriod,
    quotaPct,
  };
}

export function evaluateQuotaAndAlerts(
  record: UsageMutableFields,
  nowSec: number,
  timeZone?: string,
  hourlyThresholdBytes = getHourlyAlertThresholdBytes()
): {
  quotaPct: number | null;
  periodBytes: number;
  periodKey: string;
  quotaAlertPct: 80 | 100 | null;
  shouldAutoBlock: boolean;
  hourlyAlert: { hourKey: string; bytes: number } | null;
} {
  const snap = getPeriodUsageSnapshot(record, nowSec, timeZone);
  if (record.lastQuotaAlertPeriodKey !== snap.periodKey) {
    record.lastQuotaAlertPeriodKey = snap.periodKey;
    record.lastQuotaAlertPct = 0;
  }

  let quotaAlertPct: 80 | 100 | null = null;
  let shouldAutoBlock = false;

  if (snap.quotaBytes > 0 && snap.quotaPct !== null) {
    const prevAlert = record.lastQuotaAlertPct || 0;
    if (snap.quotaPct >= 100) {
      if (prevAlert < 100) {
        quotaAlertPct = 100;
        record.lastQuotaAlertPct = 100;
      }
      if (!record.blocked) {
        shouldAutoBlock = true;
      }
    } else if (snap.quotaPct >= 80 && prevAlert < 80) {
      quotaAlertPct = 80;
      record.lastQuotaAlertPct = 80;
    }
  }

  let hourlyAlert: { hourKey: string; bytes: number } | null = null;
  if (hourlyThresholdBytes > 0) {
    const { hourKey } = getPeriodKeys(nowSec, timeZone);
    const hBucket = record.hourly?.[hourKey];
    const hourBytes = hBucket ? hBucket.rx + hBucket.tx : 0;
    if (hourBytes >= hourlyThresholdBytes && record.lastHourlyAlertKey !== hourKey) {
      record.lastHourlyAlertKey = hourKey;
      hourlyAlert = { hourKey, bytes: hourBytes };
    }
  }

  return {
    quotaPct: snap.quotaPct,
    periodBytes: snap.periodBytes,
    periodKey: snap.periodKey,
    quotaAlertPct,
    shouldAutoBlock,
    hourlyAlert,
  };
}

export function getLastNDaysSeries(
  record: UsageMutableFields,
  days: number,
  nowSec: number,
  timeZone?: string
): Array<{ date: string; rx: number; tx: number; total: number }> {
  const count = Math.max(1, Math.min(400, Math.floor(days)));
  const tz = getUsageTimeZone(timeZone);
  const out: Array<{ date: string; rx: number; tx: number; total: number }> = [];
  const seen = new Set<string>();
  // Step backward in UTC days (handles DST cleanly when deduping by formatted date)
  for (let i = count - 1; i >= 0; i--) {
    const t = nowSec - i * 86400;
    const { dayKey } = getPeriodKeys(t, tz);
    if (seen.has(dayKey)) continue;
    seen.add(dayKey);
    const entry = record.daily?.[dayKey] || { rx: 0, tx: 0 };
    out.push({ date: dayKey, rx: entry.rx, tx: entry.tx, total: entry.rx + entry.tx });
  }
  return out;
}

export function getLastNMonthsSeries(
  record: UsageMutableFields,
  months: number,
  nowSec: number,
  timeZone?: string
): Array<{ month: string; rx: number; tx: number; total: number }> {
  const count = Math.max(1, Math.min(36, Math.floor(months)));
  const tz = getUsageTimeZone(timeZone);
  const { monthKey: currentMonth } = getPeriodKeys(nowSec, tz);
  const [yStr, mStr] = currentMonth.split('-');
  let y = Number(yStr);
  let m = Number(mStr);
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    keys.unshift(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m <= 0) {
      m = 12;
      y -= 1;
    }
  }
  return keys.map((mk) => {
    const entry = record.monthly?.[mk] || { rx: 0, tx: 0 };
    return { month: mk, rx: entry.rx, tx: entry.tx, total: entry.rx + entry.tx };
  });
}
