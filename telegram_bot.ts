import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  DEFAULT_SSH_HOST,
  RETENTION_DAYS,
  SSH_HOST_PRESETS,
  buildDarkFromDanaelAccount,
  buildNpvsFromDanaelAccount,
  isValidHostname,
  normalizeSshHost,
  type AdminAuditEntry,
  type DanaelAccountLike,
  type PublicSettings,
  type QuotaSummary,
  type TelegramActorResolution,
  type UserRole,
  type YbProfile,
  type YbUser,
} from './youngboy_module.js';
import { buildOfflineImportCodeFromAccount, buildOnlineImportCode } from './vpn_engine.js';
import {
  formatDurationCompact,
  type AccountSupervisionView,
  type HysteriaConfigRecord,
  type SupervisedServer,
  type UsageAlertPayload,
} from './supervision_engine.js';
import {
  buildUsageProgressBar,
  formatFrenchBytes,
  getPeriodKeys,
} from './usage_accumulator.js';

export interface CreationOwnerContext {
  id?: number | null;
  username: string;
  role: UserRole;
  telegramChatId?: string;
  preferredSshHost?: string;
}

export interface TelegramBridgeDeps {
  emitLog: (level: string, message: string, operationId?: number | null, ownerId?: number | null) => void;
  getRunnerState: () => { running: boolean; current_step: string; last_created_account: any };
  listAccounts: (limit?: number) => any[];
  listProxies: () => any[];
  runDiscoveryIfLow: () => void;
  autoCreateAndWait: (
    username: string,
    password: string,
    preferredServer: string,
    owner?: CreationOwnerContext
  ) => Promise<any>;
  resolveActor: (
    chatId: string,
    isAdminByEnv: boolean,
    info?: { username?: string; firstName?: string }
  ) => TelegramActorResolution;
  checkSpam: (chatId: string, tier: UserRole) => { allowed: boolean; shouldWarn: boolean; retryAfterSec: number };
  checkCreationAllowed: (actor: {
    role: UserRole;
    user?: YbUser | null;
    chatId?: string;
    channel?: 'telegram' | 'web';
  }) => { ok: true; summary: QuotaSummary } | { ok: false; reason: string; summary: QuotaSummary };
  getQuotaSummary: (actor: { role: UserRole; user?: YbUser | null; chatId?: string }) => QuotaSummary;
  issuePublicWebAccess: (
    chatId: string,
    info?: { username?: string; firstName?: string }
  ) => { username: string; password: string; user: YbUser };
  listAdjoints: () => Array<{
    id: number;
    username: string;
    active: boolean;
    createdAt: number;
    telegramChatId: string;
    maxDailyCreations: number;
    maxActiveConfigs: number;
    creationsToday: number;
    totalCreations: number;
  }>;
  createAdjoint: (
    username: string,
    password: string,
    opts?: { telegramChatId?: string; maxDailyCreations?: number; maxActiveConfigs?: number },
    actor?: { id?: number | null; username?: string; telegramChatId?: string }
  ) => { id: number; username: string; active: boolean; maxDailyCreations: number; maxActiveConfigs: number };
  updateAdjoint: (
    identifier: string | number,
    patch: {
      active?: boolean;
      telegramChatId?: string | null;
      maxDailyCreations?: number;
      maxActiveConfigs?: number;
    },
    actor?: { id?: number | null; username?: string; telegramChatId?: string }
  ) => YbUser;
  deleteAdjoint: (
    identifier: string | number,
    actor?: { id?: number | null; username?: string; telegramChatId?: string }
  ) => YbUser;
  getPublicSettings: () => PublicSettings;
  updatePublicSettings: (
    patch: Partial<PublicSettings>,
    actor?: { id?: number | null; username?: string; telegramChatId?: string }
  ) => PublicSettings;
  listPublicUsers: () => Array<any>;
  updatePublicUser: (
    chatId: string,
    patch: { suspended?: boolean; customDailyQuota?: number | null; customMaxAccounts?: number | null },
    actor?: { id?: number | null; username?: string; telegramChatId?: string }
  ) => any;
  listAuditLogs: (limit?: number) => AdminAuditEntry[];
  purgeAllExpired: (actorName?: string) => { profiles: YbProfile[]; accounts: any[] };
  getYbStats?: () => {
    initialized: boolean;
    profilesCount: number;
    adjointsCount: number;
    publicUsersCount?: number;
    historyCount: number;
    sshHostPresets?: readonly string[];
    publicSettings?: PublicSettings;
  };
  getSupervisionOverview?: (
    user: YbUser | null,
    role: UserRole,
    chatId: string
  ) => {
    stats: any;
    receiver: any;
    servers: SupervisedServer[];
    accounts: AccountSupervisionView[];
    sessions: any[];
    events: any[];
  };
  blockSshAccount?: (
    sshUsername: string,
    reason: string,
    actor: { user: YbUser | null; role: UserRole; chatId: string; name: string }
  ) => { ok: boolean; error?: string; usage?: any };
  unblockSshAccount?: (
    sshUsername: string,
    actor: { user: YbUser | null; role: UserRole; chatId: string; name: string }
  ) => { ok: boolean; error?: string; usage?: any };
  setSshBandwidthLimit?: (
    sshUsername: string,
    limitMb: number,
    actor: { user: YbUser | null; role: UserRole; chatId: string; name: string }
  ) => { ok: boolean; error?: string; usage?: any };
  generateHysteria?: (input: {
    serverHost: string;
    port?: number;
    version?: 'v2' | 'v1';
    protocolMode?: 'hysteria2' | 'hysteria1' | 'udp_custom' | 'ssh_udp' | 'zivpn';
    username?: string;
    password?: string;
    name?: string;
    enableBinding?: boolean;
    startPort?: number;
    endPort?: number;
    senderCounter?: number;
    receiverCounter?: number;
    expiresDays?: number;
    expiresDate?: string;
    owner: { id?: number | null; username: string; role: UserRole };
  }) => HysteriaConfigRecord;
  listUdpConfigs?: (user: YbUser | null, roleOverride?: UserRole) => HysteriaConfigRecord[];
  getUdpServerInfo?: (reqHostHeader?: string) => {
    host: string;
    udpPort: number;
    supervisionPort: number;
    udpListening: boolean;
    portHopping: string;
    zivpnPort?: number;
    zivpnObfs?: string;
    isCloudRunProxy?: boolean;
    vpsConfigured?: boolean;
    defaultStartPort?: number;
    defaultEndPort?: number;
    defaultSenderCounter?: number;
    defaultReceiverCounter?: number;
  };
  getUsageList?: (
    user: YbUser | null,
    roleOverride?: UserRole,
    chatId?: string
  ) => { summary: any; accounts: any[] };
  getUsageDetail?: (
    user: YbUser | null,
    targetUsername: string,
    roleOverride?: UserRole,
    chatId?: string
  ) => {
    account: any;
    daily: Array<{ date: string; rx: number; tx: number; total: number }>;
    monthly: Array<{ month: string; rx: number; tx: number; total: number }>;
    sessions: any[];
  } | null;
  getTopUsage?: (
    user: YbUser | null,
    scope?: 'day' | 'month' | 'total',
    limit?: number,
    roleOverride?: UserRole,
    chatId?: string
  ) => any[];
  resetUsageAccount?: (targetUsername: string, actorName: string) => any;
  setDailyReportSubscription?: (chatId: string, enabled: boolean) => string[];
  getDailyReportSubscribers?: () => string[];
  getLastDailyReportDay?: () => string;
  markDailyReportSent?: (dayKey: string) => void;
  getUsageTimeZone?: () => string;
}

interface TelegramStatus {
  configured: boolean;
  mode: 'disabled' | 'polling' | 'webhook';
  botUsername: string;
  webhookUrl: string;
  lastError: string;
  messagesHandled: number;
  lastPollAt: number | null;
  allowedChatsCount: number;
  adminChatsCount: number;
  semiPublic: boolean;
}

interface AdjointWizardState {
  step: 'username' | 'password' | 'quotas' | 'telegramChatId';
  username?: string;
  password?: string;
  generatedPassword?: boolean;
  maxDailyCreations?: number;
  maxActiveConfigs?: number;
  expiresAt: number;
}

export class TelegramBotBridge {
  private deps: TelegramBridgeDeps;
  private token: string;
  private webhookSecret: string;
  private allowedChats: Set<string>;
  private adminChats: Set<string>;
  private mode: 'disabled' | 'polling' | 'webhook' = 'disabled';
  private botUsername = '';
  private webhookUrl = '';
  private lastError = '';
  private messagesHandled = 0;
  private lastPollAt: number | null = null;
  private updateOffset = 0;
  private pollingActive = false;
  private pollGeneration = 0;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private reportTimer: NodeJS.Timeout | null = null;
  private lastWebhookCheckAt = 0;
  private manualModeOverride: 'polling' | 'webhook' | null = null;
  private stopped = false;
  private selectedHosts = new Map<string, string>();
  private adminWizard = new Map<string, AdjointWizardState>();
  private seenWebhookUpdateIds = new Set<number>();
  private observedPublicBaseUrl = '';
  private lastPromoteCheckByUrl = new Map<string, number>();
  private promoteInFlight = false;

  constructor(deps: TelegramBridgeDeps) {
    this.deps = deps;
    this.token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    this.webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();

    // TELEGRAM_ALLOWED_CHAT_IDS & TELEGRAM_ADMIN_CHAT_IDS grant privileged admin access;
    // they NEVER block public users from starting the bot in semi-public mode.
    this.allowedChats = new Set(
      (process.env.TELEGRAM_ALLOWED_CHAT_IDS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const explicitAdmins = (process.env.TELEGRAM_ADMIN_CHAT_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    this.adminChats = new Set([...explicitAdmins, ...Array.from(this.allowedChats)]);
  }

  getStatus(): TelegramStatus {
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const suggestedWebhook = appUrl ? `${appUrl}/api/telegram/webhook` : '';
    const pubSettings = this.deps.getPublicSettings();
    return {
      configured: Boolean(this.token),
      mode: this.token ? this.mode : 'disabled',
      botUsername: this.botUsername,
      webhookUrl: this.webhookUrl || suggestedWebhook,
      lastError: this.lastError,
      messagesHandled: this.messagesHandled,
      lastPollAt: this.lastPollAt,
      allowedChatsCount: this.allowedChats.size,
      adminChatsCount: this.adminChats.size,
      semiPublic: pubSettings.publicBotEnabled,
    };
  }

  isAdminChat(chatId: string): boolean {
    const clean = String(chatId || '').trim();
    return Boolean(clean) && (this.adminChats.has(clean) || this.allowedChats.has(clean));
  }

  getNotificationTargets(): string[] {
    return Array.from(new Set([...Array.from(this.adminChats), ...Array.from(this.allowedChats)]));
  }

  getSelectedHost(chatId: string): string {
    return this.selectedHosts.get(chatId) || DEFAULT_SSH_HOST;
  }

  resolveHostArg(rawArg?: string): string | null {
    const val = String(rawArg || '').trim();
    if (!val) return null;
    if (/^[1-9]$/.test(val)) {
      const idx = Number(val) - 1;
      return SSH_HOST_PRESETS[idx] || null;
    }
    const lower = val.toLowerCase();
    if (lower === 'm.batch.col') return 'm.batch.com';
    const preset = SSH_HOST_PRESETS.find((h) => h.toLowerCase() === lower);
    if (preset) return preset;
    if (val.includes('.') && isValidHostname(val)) return normalizeSshHost(val);
    return null;
  }

  setSelectedHost(chatId: string, host: string): string {
    const clean = normalizeSshHost(host);
    this.selectedHosts.set(chatId, clean);
    return clean;
  }

  private hostKeyboard(activeHost: string) {
    return {
      inline_keyboard: [
        ...SSH_HOST_PRESETS.map((h) => [
          {
            text: `${h === activeHost ? '✅ ' : ''}${h}`,
            callback_data: `set_host:${h}`,
          },
        ]),
        [
          { text: '➕ Créer SSH', callback_data: 'menu:create' },
          { text: '📊 Mon Quota', callback_data: 'menu:quota' },
        ],
      ],
    };
  }

  private adminPanelKeyboard() {
    return {
      inline_keyboard: [
        [
          { text: '➕ Créer un adjoint', callback_data: 'admin:add_adjoint' },
          { text: '👥 Liste des adjoints', callback_data: 'admin:adjoints' },
        ],
        [
          { text: '🌐 Utilisateurs publics', callback_data: 'admin:public_users' },
          { text: '📜 Logs d’audit', callback_data: 'admin:audit' },
        ],
        [
          { text: '🧹 Purger (> 4j)', callback_data: 'admin:purge' },
          { text: '🔙 Menu principal', callback_data: 'menu:home' },
        ],
      ],
    };
  }

  private generateSecureAdjointPassword(): string {
    const raw = crypto.randomBytes(12).toString('base64url').replace(/[^a-zA-Z0-9]/g, '');
    return (`Yb@${raw}9aZ`).slice(0, 14);
  }

  private async sendAdminPanel(chatId: string): Promise<void> {
    const st = this.deps.getYbStats?.();
    const s = this.deps.getPublicSettings();
    await this.sendMessage(
      chatId,
      [
        '🛡️ Panneau Administrateur Telegram',
        `• Adjoints : ${st?.adjointsCount ?? 0}`,
        `• Utilisateurs publics : ${st?.publicUsersCount ?? 0}`,
        `• Configs actives : ${st?.profilesCount ?? 0}`,
        `• Mode Semi-Public : Bot=${s.publicBotEnabled ? 'ON' : 'OFF'} · Web=${s.publicWebEnabled ? 'ON' : 'OFF'}`,
        `• Limite publique : ${s.dailyLimit}/jour · max ${s.maxActiveAccounts} actifs · cooldown ${s.cooldownSeconds}s · anti-spam ${s.spamMaxMsgsPer15s}/15s`,
        '',
        'Commandes rapides :',
        '/adjoints · /add_adjoint · /link_adjoint · /set_adjoint_quota',
        '/public_toggle <on|off> · /public_quota <jour> <max> [cooldown] [spam]',
        '/public_users · /set_user_quota · /suspend <id> · /unsuspend <id> · /audit · /purge',
      ].join('\n'),
      this.adminPanelKeyboard()
    );
  }

  private async sendAdjointsList(chatId: string): Promise<void> {
    const list = this.deps.listAdjoints();
    if (!list.length) {
      await this.sendMessage(
        chatId,
        'Aucun compte adjoint enregistré.\nAppuyez sur "➕ Créer un adjoint" ci-dessous ou envoyez /add_adjoint.',
        {
          inline_keyboard: [
            [{ text: '➕ Créer un adjoint', callback_data: 'admin:add_adjoint' }],
            [{ text: '🛡️ Panneau Admin', callback_data: 'menu:admin' }],
          ],
        }
      );
      return;
    }
    const lines = [
      `👥 Adjoints (${list.length}) :`,
      ...list.map(
        (u) =>
          `#${u.id} · ${u.username} — ${u.active ? '✅ Actif' : '⛔ Suspendu'} · Quota ${u.creationsToday}/${u.maxDailyCreations}/j · Max ${u.maxActiveConfigs} · TG: ${u.telegramChatId || 'non lié'}`
      ),
      '',
      'Actions rapides : /link_adjoint <user|id> <tgChatId|none> · /set_adjoint_quota <user|id> <jour> [max] · /del_adjoint <user|id>',
    ];
    const toggleRows = list.slice(0, 6).map((u) => [
      {
        text: u.active ? `⛔ Suspendre ${u.username}` : `✅ Réactiver ${u.username}`,
        callback_data: `adj_toggle:${u.id}`,
      },
    ]);
    await this.sendMessage(chatId, lines.join('\n'), {
      inline_keyboard: [
        [{ text: '➕ Créer un adjoint', callback_data: 'admin:add_adjoint' }],
        ...toggleRows,
        [{ text: '🛡️ Panneau Admin', callback_data: 'menu:admin' }],
      ],
    });
  }

  private async startAdjointWizard(chatId: string, prefilledUsername?: string): Promise<void> {
    const expiresAt = Date.now() + 10 * 60_000;
    if (prefilledUsername) {
      const clean = prefilledUsername.trim();
      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(clean)) {
        await this.sendMessage(
          chatId,
          '❌ Identifiant invalide (3 à 32 caractères : lettres, chiffres, _, ., -).'
        );
        return;
      }
      this.adminWizard.set(chatId, { step: 'password', username: clean, expiresAt });
      await this.sendMessage(
        chatId,
        [
          `➕ Création d'adjoint — Identifiant : ${clean}`,
          '',
          'Étape 2/4 : Envoyez le mot de passe de cet adjoint (12 caractères minimum), ou cliquez sur le bouton ci-dessous pour en générer un automatiquement.',
        ].join('\n'),
        {
          inline_keyboard: [
            [{ text: '🎲 Générer mot de passe sécurisé', callback_data: 'admin:gen_adj_pass' }],
            [{ text: '❌ Annuler', callback_data: 'admin:cancel_wizard' }],
          ],
        }
      );
      return;
    }

    this.adminWizard.set(chatId, { step: 'username', expiresAt });
    await this.sendMessage(
      chatId,
      [
        '➕ Création d’un nouveau compte Adjoint',
        '',
        'Étape 1/4 : Envoyez l’identifiant souhaité pour cet adjoint (3 à 32 caractères, ex : revendeur_01).',
        '',
        '(Astuce : vous pouvez aussi créer en 1 ligne avec /add_adjoint <user> <pass> [quotaJour] [maxActifs] [tgChatId])',
      ].join('\n'),
      {
        inline_keyboard: [[{ text: '❌ Annuler', callback_data: 'admin:cancel_wizard' }]],
      }
    );
  }

  private async promptAdjointQuotasStep(chatId: string, state: AdjointWizardState): Promise<void> {
    state.step = 'quotas';
    state.expiresAt = Date.now() + 10 * 60_000;
    this.adminWizard.set(chatId, state);
    await this.sendMessage(
      chatId,
      [
        `✅ Mot de passe enregistré pour ${state.username}.`,
        '',
        'Étape 3/4 : Choisissez les quotas de cet adjoint ci-dessous, ou envoyez deux nombres (ex : 30 80 pour 30/jour et 80 actifs max).',
      ].join('\n'),
      {
        inline_keyboard: [
          [
            { text: '10/jour · max 25', callback_data: 'admin:adj_quota:10:25' },
            { text: '20/jour · max 50 (Défaut)', callback_data: 'admin:adj_quota:20:50' },
          ],
          [
            { text: '50/jour · max 100', callback_data: 'admin:adj_quota:50:100' },
            { text: '100/jour · max 200', callback_data: 'admin:adj_quota:100:200' },
          ],
          [{ text: '❌ Annuler', callback_data: 'admin:cancel_wizard' }],
        ],
      }
    );
  }

  private async promptAdjointTelegramStep(chatId: string, state: AdjointWizardState): Promise<void> {
    state.step = 'telegramChatId';
    state.expiresAt = Date.now() + 10 * 60_000;
    this.adminWizard.set(chatId, state);
    await this.sendMessage(
      chatId,
      [
        `📊 Quotas sélectionnés : ${state.maxDailyCreations ?? 20}/jour · max ${state.maxActiveConfigs ?? 50} actifs.`,
        '',
        'Étape 4/4 : Envoyez le Chat ID Telegram de l’adjoint pour lier automatiquement son compte Telegram (il l’obtient avec /myid), ou cliquez sur Ignorer.',
      ].join('\n'),
      {
        inline_keyboard: [
          [{ text: '⏭️ Ignorer (sans Chat ID)', callback_data: 'admin:skip_adj_tg' }],
          [{ text: '❌ Annuler', callback_data: 'admin:cancel_wizard' }],
        ],
      }
    );
  }

  private async finalizeAdjointWizard(
    chatId: string,
    actor: TelegramActorResolution,
    state: AdjointWizardState,
    telegramChatId?: string
  ): Promise<void> {
    if (!state.username || !state.password) {
      this.adminWizard.delete(chatId);
      await this.sendMessage(chatId, '❌ Session de création expirée. Recommencez avec /add_adjoint.');
      return;
    }
    const adminActor = {
      id: actor.ybUser?.id ?? null,
      username: actor.ybUser?.username || `tg_admin_${chatId}`,
      telegramChatId: chatId,
    };
    const created = this.deps.createAdjoint(
      state.username,
      state.password,
      {
        maxDailyCreations: state.maxDailyCreations ?? 20,
        maxActiveConfigs: state.maxActiveConfigs ?? 50,
        telegramChatId: telegramChatId || undefined,
      },
      adminActor
    );
    this.adminWizard.delete(chatId);
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    await this.sendMessage(
      chatId,
      [
        `✅ Compte Adjoint créé (#${created.id})`,
        `• Identifiant : ${created.username}`,
        state.generatedPassword
          ? `• Mot de passe généré : ${state.password}`
          : '• Mot de passe : défini manuellement',
        `• Quotas : ${created.maxDailyCreations}/jour · max ${created.maxActiveConfigs} actifs`,
        `• Chat ID Telegram lié : ${telegramChatId || 'non lié (/link_adjoint pour lier plus tard)'}`,
        appUrl ? `• Interface Web : ${appUrl}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      {
        inline_keyboard: [
          [
            { text: '➕ Créer un autre adjoint', callback_data: 'admin:add_adjoint' },
            { text: '👥 Liste des adjoints', callback_data: 'admin:adjoints' },
          ],
          [{ text: '🛡️ Panneau Admin', callback_data: 'menu:admin' }],
        ],
      }
    );
  }

  private async handleAdjointWizardStep(
    chatId: string,
    actor: TelegramActorResolution,
    text: string
  ): Promise<void> {
    const state = this.adminWizard.get(chatId);
    if (!state || Date.now() > state.expiresAt) {
      this.adminWizard.delete(chatId);
      await this.sendMessage(chatId, '⏳ Assistant expiré. Utilisez /add_adjoint pour recommencer.');
      return;
    }
    const cleanText = text.trim();

    if (state.step === 'username') {
      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(cleanText)) {
        await this.sendMessage(
          chatId,
          '❌ Identifiant invalide. Utilisez 3 à 32 caractères (lettres, chiffres, _, ., -) ou /cancel pour annuler.'
        );
        return;
      }
      if (this.deps.listAdjoints().some((u) => u.username.toLowerCase() === cleanText.toLowerCase())) {
        await this.sendMessage(chatId, '❌ Cet identifiant est déjà utilisé. Envoyez un autre identifiant :');
        return;
      }
      state.username = cleanText;
      state.step = 'password';
      state.expiresAt = Date.now() + 10 * 60_000;
      this.adminWizard.set(chatId, state);
      await this.sendMessage(
        chatId,
        [
          `✅ Identifiant : ${cleanText}`,
          '',
          'Étape 2/4 : Envoyez le mot de passe de cet adjoint (12 caractères minimum) ou générez-en un automatiquement :',
        ].join('\n'),
        {
          inline_keyboard: [
            [{ text: '🎲 Générer mot de passe sécurisé', callback_data: 'admin:gen_adj_pass' }],
            [{ text: '❌ Annuler', callback_data: 'admin:cancel_wizard' }],
          ],
        }
      );
      return;
    }

    if (state.step === 'password') {
      if (cleanText.length < 12) {
        await this.sendMessage(
          chatId,
          '❌ Mot de passe trop court (12 caractères minimum). Réessayez ou cliquez sur "🎲 Générer mot de passe sécurisé".',
          {
            inline_keyboard: [
              [{ text: '🎲 Générer mot de passe sécurisé', callback_data: 'admin:gen_adj_pass' }],
              [{ text: '❌ Annuler', callback_data: 'admin:cancel_wizard' }],
            ],
          }
        );
        return;
      }
      state.password = cleanText;
      state.generatedPassword = false;
      await this.promptAdjointQuotasStep(chatId, state);
      return;
    }

    if (state.step === 'quotas') {
      const nums = cleanText.split(/[\s,;:/]+/).filter(Boolean);
      if (!nums.length || !/^\d+$/.test(nums[0])) {
        await this.sendMessage(
          chatId,
          '❌ Format invalide. Envoyez par exemple `20 50` (quotaJour maxActifs) ou choisissez un bouton ci-dessus.'
        );
        return;
      }
      state.maxDailyCreations = Math.max(1, Math.min(5000, Number(nums[0])));
      state.maxActiveConfigs =
        nums[1] && /^\d+$/.test(nums[1]) ? Math.max(1, Math.min(5000, Number(nums[1]))) : 50;
      await this.promptAdjointTelegramStep(chatId, state);
      return;
    }

    if (state.step === 'telegramChatId') {
      const lower = cleanText.toLowerCase();
      if (['none', 'aucun', 'skip', 'ignorer', '-'].includes(lower)) {
        await this.finalizeAdjointWizard(chatId, actor, state);
        return;
      }
      if (!/^-?\d{4,20}$/.test(cleanText)) {
        await this.sendMessage(
          chatId,
          '❌ Chat ID Telegram invalide (chiffres uniquement, ex : 123456789). Réessayez ou cliquez sur Ignorer.'
        );
        return;
      }
      await this.finalizeAdjointWizard(chatId, actor, state, cleanText);
    }
  }

  private personalMenuKeyboard(tier: UserRole, activeHost: string) {
    const rows: Array<Array<{ text: string; callback_data: string }>> = [
      [
        { text: '➕ Créer un compte SSH', callback_data: 'menu:create' },
        { text: '🌐 Créer UDP Custom', callback_data: 'menu:create_udp' },
      ],
      [
        { text: '⚡ Config ZIVPN UDP', callback_data: 'menu:create_zivpn' },
        { text: '📡 Mes comptes UDP/ZIVPN', callback_data: 'menu:udplist' },
      ],
      [
        { text: '📦 Comptes SSH', callback_data: 'menu:accounts' },
        { text: `🛰️ Host (${activeHost})`, callback_data: 'menu:host' },
      ],
      [
        { text: '📈 Consommation', callback_data: 'conso_list' },
        { text: '📊 Mon Quota', callback_data: 'menu:quota' },
      ],
      [{ text: '🌐 Mon Espace Web', callback_data: 'menu:web' }],
    ];
    if (tier === 'admin') {
      rows.push([
        { text: '➕ Créer un adjoint', callback_data: 'admin:add_adjoint' },
        { text: '🛡️ Panneau Admin', callback_data: 'menu:admin' },
      ]);
    }
    return { inline_keyboard: rows };
  }

  private filterAccountsForActor(accounts: any[], chatId: string, actor: TelegramActorResolution): any[] {
    if (actor.tier === 'admin') return accounts;
    const uid = actor.ybUser?.id ?? actor.pubUser?.webUserId ?? null;
    return accounts.filter((a) => {
      if (uid != null && a.owner_id != null && Number(a.owner_id) === uid) return true;
      if (a.telegram_chat_id && String(a.telegram_chat_id) === chatId) return true;
      return false;
    });
  }

  private formatQuotaBlock(q: QuotaSummary, tier: UserRole): string {
    const roleLabel = tier === 'admin' ? 'Administrateur Principal' : tier === 'adjoint' ? 'Adjoint' : 'Utilisateur Public';
    const dailyStr = q.dailyLimit <= 0 && tier === 'admin' ? `${q.dailyUsed} / Illimité` : `${q.dailyUsed} / ${q.dailyLimit}`;
    const activeStr = q.maxActive <= 0 && tier === 'admin' ? `${q.activeUsed} / Illimité` : `${q.activeUsed} / ${q.maxActive}`;
    return [
      `📊 Profil & Quotas (${roleLabel})`,
      `• Créations aujourd'hui : ${dailyStr}`,
      `• Comptes / Configs actifs : ${activeStr}`,
      `• Total historique : ${q.totalCreations}`,
      `• Conservation auto : ${q.retentionDays} jours`,
      q.cooldownSeconds > 0
        ? `• Cooldown : ${q.cooldownSeconds}s${q.remainingCooldownSec > 0 ? ` (encore ${q.remainingCooldownSec}s)` : ' (prêt)'}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async callApi(method: string, payload?: Record<string, any>, timeoutMs = 15_000): Promise<any> {
    if (!this.token) throw new Error('TELEGRAM_BOT_TOKEN non configuré');
    const resp = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.ok) {
      const err: any = new Error(data?.description || `Telegram HTTP ${resp.status}`);
      err.statusCode = resp.status;
      throw err;
    }
    return data.result;
  }

  private async sendMessage(chatId: number | string, text: string, replyMarkup?: Record<string, any>): Promise<void> {
    const chunks: string[] = [];
    let rest = String(text || '');
    while (rest.length > 3900) {
      chunks.push(rest.slice(0, 3900));
      rest = rest.slice(3900);
    }
    if (rest) chunks.push(rest);

    for (let i = 0; i < chunks.length; i++) {
      const payload: Record<string, any> = {
        chat_id: chatId,
        text: chunks[i],
        disable_web_page_preview: true,
      };
      if (replyMarkup && i === chunks.length - 1) payload.reply_markup = replyMarkup;
      await this.callApi('sendMessage', payload);
    }
  }

  private async sendDocument(
    chatId: number | string,
    filename: string,
    content: string,
    caption = ''
  ): Promise<void> {
    if (!this.token) return;
    let lastErr: any = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const form = new FormData();
        form.append('chat_id', String(chatId));
        if (caption) form.append('caption', caption);
        const bytes = Buffer.from(String(content || ''), 'utf8');
        form.append('document', new Blob([bytes], { type: 'application/octet-stream' }), filename);
        const resp = await fetch(`https://api.telegram.org/bot${this.token}/sendDocument`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(20_000),
        });
        const data: any = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.ok) {
          throw new Error(data?.description || `sendDocument HTTP ${resp.status}`);
        }
        return;
      } catch (err: any) {
        lastErr = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 600));
        }
      }
    }
    throw lastErr || new Error('sendDocument failed');
  }

  async notifyCreation(kind: 'ssh' | 'profile', item: any): Promise<void> {
    const targets = this.getNotificationTargets();
    if (!this.token || !targets.length || !item) return;
    const text =
      kind === 'ssh'
        ? [
            `🔔 Nouveau compte SSH créé (#${item.id || '?'})`,
            `👤 Utilisateur : ${item.full_username || item.username}`,
            `🔑 Mot de passe : ${item.password}`,
            `🏷️ Créateur : ${item.owner_name || 'admin'} (${item.owner_role || 'admin'})`,
            `📡 Serveur : ${item.server_address} (${item.server_name || 'CloudFront'})`,
            `🔌 Port : ${item.port || '80 / 443'}`,
            `⏳ Expiration : ${item.expires_at || `${RETENTION_DAYS} jours`}`,
            `🛰️ IP utilisée : ${item.public_ip_used || 'n/d'}`,
          ].join('\n')
        : [
            `📦 Nouvelle configuration .${item.app} créée`,
            `🏷️ Nom : ${item.label}`,
            `👤 Propriétaire : ${item.ownerName || 'admin'}`,
            `🔐 SSH : ${item.sshuser}@${item.sshhost}:${item.port}`,
            `🌐 Front / Dist : ${item.front} / ${item.distribution}`,
            `⏳ Expire le : ${new Date(item.expires).toISOString()}`,
          ].join('\n');

    for (const chatId of targets) {
      await this.sendMessage(chatId, text).catch((err) => {
        this.deps.emitLog('WARNING', `[Telegram] Notification création échouée (${chatId}) : ${err?.message || err}`);
      });
    }
  }

  async notifyExpiration(expiredProfiles: YbProfile[]): Promise<void> {
    const targets = this.getNotificationTargets();
    if (!this.token || !targets.length || !expiredProfiles.length) return;
    const lines = [
      `⏰ Expiration automatique (${RETENTION_DAYS} jours) — ${expiredProfiles.length} configuration(s) supprimée(s) :`,
      ...expiredProfiles
        .slice(0, 15)
        .map((p) => `• [${p.ownerName}] ${p.label} (.${p.app}) — ${p.sshuser}@${p.sshhost}:${p.port}`),
    ];
    const msg = lines.join('\n');
    for (const chatId of targets) {
      await this.sendMessage(chatId, msg).catch((err) => {
        this.deps.emitLog('WARNING', `[Telegram] Notification expiration échouée (${chatId}) : ${err?.message || err}`);
      });
    }
  }

  async notifyAccountExpiration(expiredAccounts: any[]): Promise<void> {
    const targets = this.getNotificationTargets();
    if (!this.token || !targets.length || !expiredAccounts.length) return;
    const lines = [
      `⏰ Expiration automatique (${RETENTION_DAYS} jours) — ${expiredAccounts.length} compte(s) SSH supprimé(s) :`,
      ...expiredAccounts
        .slice(0, 15)
        .map((a) => `• [${a.owner_name || 'public'}] ${a.full_username} @ ${a.server_address || ''}`),
    ];
    const msg = lines.join('\n');
    for (const chatId of targets) {
      await this.sendMessage(chatId, msg).catch(() => {});
    }
  }

  private build7DaySparkline(daily: Array<{ date: string; rx: number; tx: number; total: number }>): string {
    const last7 = daily.slice(-7);
    if (!last7.length) return 'aucune donnée';
    const bars = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
    const maxVal = Math.max(1, ...last7.map((d) => d.total));
    return last7
      .map((d) => {
        if (d.total <= 0) return '▁';
        const idx = Math.min(bars.length - 1, Math.max(1, Math.round((d.total / maxVal) * (bars.length - 1))));
        return bars[idx];
      })
      .join('');
  }

  private buildUsageListView(chatId: string, actor: TelegramActorResolution): { text: string; replyMarkup?: Record<string, any> } {
    const res = this.deps.getUsageList?.(actor.ybUser || null, actor.tier, chatId);
    if (!res || !res.accounts.length) {
      return {
        text: '📊 Aucune consommation enregistrée dans votre périmètre pour le moment.',
      };
    }
    const s = res.summary || {};
    const speedLine =
      (s.totalDownloadMbps > 0 || s.totalUploadMbps > 0)
        ? `• Débit actuel : ↓ ${s.totalDownloadMbps || 0} Mbps · ↑ ${s.totalUploadMbps || 0} Mbps`
        : '';
    const lines = [
      `📊 Consommation de données (${res.accounts.length} compte(s))`,
      `• Total cumulé : ${formatFrenchBytes(s.totalBytes || 0)} (↓ ${formatFrenchBytes(s.totalRx || 0)} · ↑ ${formatFrenchBytes(s.totalTx || 0)})`,
      `• Aujourd’hui : ${formatFrenchBytes(s.todayBytes || 0)} · Ce mois : ${formatFrenchBytes(s.monthBytes || 0)}`,
      speedLine,
      '',
      ...res.accounts.slice(0, 15).map((a: any) => {
        const icon = a.blocked ? '⛔' : a.status === 'CONNECTÉ' ? '🟢' : '🔴';
        const qTxt = a.quotaBytes > 0 ? ` · ${buildUsageProgressBar(a.quotaPct, 8)}` : '';
        const spdTxt = a.status === 'CONNECTÉ' && (a.downloadMbps > 0 || a.uploadMbps > 0)
          ? ` · ⚡ ↓${a.downloadMbps || 0}/↑${a.uploadMbps || 0} Mbps`
          : '';
        return `${icon} ${a.user} — ${formatFrenchBytes(a.totalBytes)} (Auj. ${formatFrenchBytes(a.todayBytes)} · Mois ${formatFrenchBytes(a.monthBytes)})${spdTxt}${qTxt}`;
      }),
      res.accounts.length > 15 ? `\n(${res.accounts.length - 15} autre(s) — utilisez /conso <compte>)` : '\nDétails : /conso <compte>',
    ].filter(Boolean);
    const quickButtons = res.accounts.slice(0, 4).map((a: any) => ({
      text: `🔍 ${String(a.user).slice(0, 18)}`,
      callback_data: `conso_ref:${String(a.user).slice(0, 48)}`,
    }));
    const rows: any[] = [];
    if (quickButtons.length >= 2) {
      rows.push(quickButtons.slice(0, 2));
      if (quickButtons.length > 2) rows.push(quickButtons.slice(2, 4));
    } else if (quickButtons.length === 1) {
      rows.push(quickButtons);
    }
    rows.push([{ text: '🔄 Actualiser', callback_data: 'conso_list' }]);
    return { text: lines.join('\n'), replyMarkup: { inline_keyboard: rows } };
  }

  private buildUsageDetailView(
    detail: {
      account: any;
      daily: Array<{ date: string; rx: number; tx: number; total: number }>;
      monthly: Array<{ month: string; rx: number; tx: number; total: number }>;
      sessions: any[];
    },
    actorTier: UserRole,
    show7Days = false
  ): { text: string; replyMarkup: Record<string, any> } {
    const a = detail.account;
    const icon = a.blocked ? '⛔' : a.status === 'CONNECTÉ' ? '🟢' : a.status === 'ÉTAT INCONNU' ? '🟡' : '🔴';
    const periodLabel = a.quotaPeriod === 'daily' ? 'jour' : a.quotaPeriod === 'monthly' ? 'mois' : 'total';
    const sinceStr = new Date((a.since || Math.floor(Date.now() / 1000)) * 1000).toLocaleDateString('fr-FR');
    const last7 = detail.daily.slice(-7);
    const spark = this.build7DaySparkline(last7);

    const liveSpd = a.status === 'CONNECTÉ' && (a.downloadMbps > 0 || a.uploadMbps > 0)
      ? `• Débit temps réel : ↓ ${a.downloadMbps || 0} Mbps · ↑ ${a.uploadMbps || 0} Mbps${a.pingMs != null ? ` (${a.pingMs} ms)` : ''}`
      : '';
    const lines = [
      `📊 Consommation — ${a.user}`,
      `• Statut : ${icon} ${a.status}${a.blocked ? ' (BLOQUÉ)' : ''}`,
      liveSpd,
      `• Total depuis le ${sinceStr} : ${formatFrenchBytes(a.totalBytes)}`,
      `  ↳ Reçu (↓) : ${formatFrenchBytes(a.totalRx)} · Envoyé (↑) : ${formatFrenchBytes(a.totalTx)}`,
      `• Aujourd’hui : ${formatFrenchBytes(a.todayBytes)} (↓ ${formatFrenchBytes(a.todayRx)} · ↑ ${formatFrenchBytes(a.todayTx)})`,
      `• Ce mois : ${formatFrenchBytes(a.monthBytes)}`,
      a.quotaBytes > 0
        ? `• Quota (${periodLabel}) : ${buildUsageProgressBar(a.quotaPct)} (${formatFrenchBytes(a.periodBytes)} / ${formatFrenchBytes(a.quotaBytes)})`
        : '• Quota : Illimité',
      `• Tendance 7j : ${spark}`,
    ].filter(Boolean);

    if (show7Days && last7.length) {
      lines.push('', '📅 Détail des 7 derniers jours :');
      const max7 = Math.max(1, ...last7.map((d) => d.total));
      for (const d of last7) {
        const blocks = Math.round((d.total / max7) * 6);
        const mini = `${'█'.repeat(blocks)}${'░'.repeat(6 - blocks)}`;
        lines.push(`• ${d.date.slice(5)} : ${mini} ${formatFrenchBytes(d.total)}`);
      }
    }

    const lastSess = detail.sessions?.[0];
    if (lastSess) {
      const dur = Math.max(0, Number(lastSess.endedAt || lastSess.startedAt) - Number(lastSess.startedAt || 0));
      lines.push(
        '',
        `🔌 Dernière session : ${lastSess.host || '—'}${lastSess.platform ? ` (${lastSess.platform})` : ''} · ${formatDurationCompact(dur)} · ${formatFrenchBytes((lastSess.rx || 0) + (lastSess.tx || 0))}`
      );
    }

    const keyUser = String(a.user).slice(0, 48);
    const rows: Array<Array<{ text: string; callback_data: string }>> = [
      [
        { text: '🔄 Actualiser', callback_data: `conso_ref:${keyUser}` },
        { text: '📅 7 jours', callback_data: `conso_7d:${keyUser}` },
      ],
    ];
    if (actorTier === 'admin') {
      rows.push([
        { text: '♻️ Remettre à zéro', callback_data: `conso_rst_ask:${keyUser}` },
        { text: '📋 Liste', callback_data: 'conso_list' },
      ]);
    } else {
      rows.push([{ text: '📋 Liste', callback_data: 'conso_list' }]);
    }
    return { text: lines.join('\n'), replyMarkup: { inline_keyboard: rows } };
  }

  async notifyUsageAlert(alert: UsageAlertPayload): Promise<void> {
    if (!this.token || !alert) return;
    const targets = new Set<string>(this.getNotificationTargets());
    if (alert.telegramChatId && /^-?\d+$/.test(String(alert.telegramChatId).trim())) {
      targets.add(String(alert.telegramChatId).trim());
    }
    if (!targets.size) return;

    const periodLabel = alert.quotaPeriod === 'daily' ? 'jour' : alert.quotaPeriod === 'monthly' ? 'mois' : 'total';
    let text = '';
    if (alert.kind === 'quota_80') {
      text = [
        `⚠️ Alerte quota (80 %) — ${alert.sshUsername}`,
        `• Période : ${periodLabel}`,
        `• Consommé : ${formatFrenchBytes(alert.periodBytes)} / ${formatFrenchBytes(alert.quotaBytes)} (${alert.pct ?? 80} %)`,
      ].join('\n');
    } else if (alert.kind === 'quota_100') {
      text = [
        `⛔ Quota dépassé (100 %) — ${alert.sshUsername}`,
        `• Période : ${periodLabel}`,
        `• Consommé : ${formatFrenchBytes(alert.periodBytes)} / ${formatFrenchBytes(alert.quotaBytes)}`,
        '• Action : compte automatiquement bloqué jusqu’au prochain cycle ou déblocage.',
      ].join('\n');
    } else {
      text = [
        `🚨 Pic de consommation horaire — ${alert.sshUsername}`,
        `• Volume sur la dernière heure : ${formatFrenchBytes(alert.hourlyBytes || 0)}`,
        `• Total cumulé : ${formatFrenchBytes(alert.periodBytes)}`,
      ].join('\n');
    }

    for (const chatId of targets) {
      await this.sendMessage(chatId, text).catch(() => {});
    }
  }

  private async checkAndSendDailyReport(): Promise<void> {
    if (!this.token || this.stopped) return;
    const subscribers = this.deps.getDailyReportSubscribers?.() || [];
    if (!subscribers.length) return;
    const tz = this.deps.getUsageTimeZone?.() || 'UTC';
    const { dayKey, hourKey } = getPeriodKeys(Math.floor(Date.now() / 1000), tz);
    const currentHour = Number((hourKey.split('T')[1] || '0').slice(0, 2));
    const targetHour = Math.max(0, Math.min(23, Number(process.env.USAGE_REPORT_HOUR || 20) || 20));
    if (currentHour < targetHour) return;
    if (this.deps.getLastDailyReportDay?.() === dayKey) return;

    this.deps.markDailyReportSent?.(dayKey);
    for (const chatId of subscribers) {
      try {
        const actor = this.deps.resolveActor(chatId, this.isAdminChat(chatId));
        const res = this.deps.getUsageList?.(actor.ybUser || null, actor.tier, chatId);
        const top = this.deps.getTopUsage?.(actor.ybUser || null, 'day', 5, actor.tier, chatId) || [];
        if (!res) continue;
        const s = res.summary || {};
        const lines = [
          `📅 Rapport journalier de consommation (${dayKey} · ${tz})`,
          `• Aujourd’hui : ${formatFrenchBytes(s.todayBytes || 0)}`,
          `• Ce mois : ${formatFrenchBytes(s.monthBytes || 0)}`,
          `• Cumul total : ${formatFrenchBytes(s.totalBytes || 0)}`,
          `• Comptes suivis : ${s.accountsCount || 0} · Bloqués : ${s.blockedCount || 0}`,
          '',
          top.length ? '🏆 Top 5 du jour :' : 'Aucun trafic aujourd’hui.',
          ...top.map(
            (a: any, idx: number) => `${idx + 1}. ${a.user} — ${formatFrenchBytes(a.todayBytes || 0)} (Total ${formatFrenchBytes(a.totalBytes || 0)})`
          ),
        ];
        await this.sendMessage(chatId, lines.join('\n')).catch(() => {});
      } catch {
        // ignore single subscriber failure
      }
    }
  }

  private formatAccountSummary(acc: any, sshHost: string = DEFAULT_SSH_HOST): string {
    const lines = [
      `✅ Compte SSH #${acc.id}`,
      `👤 Utilisateur : ${acc.full_username}`,
      `🔑 Mot de passe : ${acc.password}`,
      acc.uuid ? `🆔 UUID : ${acc.uuid}` : '',
      `🌍 Serveur : ${acc.server_name || ''} (${acc.server_city || ''})`,
      `📡 CloudFront : ${acc.server_address}`,
      `🛰️ SSH Host actif : ${sshHost}`,
      `🔌 Ports : ${acc.port || '80 / 443'}`,
      `⏳ Expiration : ${acc.expires_at || `${RETENTION_DAYS} jours`}`,
      acc.ssh_payload ? `\nPayload SSH:\n${acc.ssh_payload}` : '',
      acc.vless_wss_uri ? `\nVLESS WSS (443):\n${acc.vless_wss_uri}` : '',
      acc.vmess_wss_uri ? `\nVMESS WSS (443):\n${acc.vmess_wss_uri}` : '',
      `\nChanger SSH Host : /host · Exporter : /npvs ${acc.id} · /dark ${acc.id}`,
    ];
    return lines.filter(Boolean).join('\n');
  }

  private buildCreationOwnerContext(
    chatId: string,
    actor: TelegramActorResolution,
    tgUsername?: string,
    preferredSshHost?: string
  ): CreationOwnerContext {
    if (actor.tier === 'admin') {
      return {
        id: actor.ybUser?.id ?? null,
        username: actor.ybUser?.username || 'admin',
        role: 'admin',
        telegramChatId: chatId,
        preferredSshHost,
      };
    }
    if (actor.tier === 'adjoint' && actor.ybUser) {
      return {
        id: actor.ybUser.id,
        username: actor.ybUser.username,
        role: 'adjoint',
        telegramChatId: chatId,
        preferredSshHost,
      };
    }
    const cleanHint = tgUsername ? `@${tgUsername}` : `tg_${chatId}`;
    return {
      id: actor.ybUser?.id ?? actor.pubUser?.webUserId ?? null,
      username: cleanHint,
      role: 'public',
      telegramChatId: chatId,
      preferredSshHost,
    };
  }

  private async executeCreateCommand(
    chatId: string,
    actor: TelegramActorResolution,
    args: string[],
    tgUsername?: string
  ): Promise<void> {
    const check = this.deps.checkCreationAllowed({
      role: actor.tier,
      user: actor.ybUser,
      chatId,
      channel: 'telegram',
    });
    if (!check.ok) {
      await this.sendMessage(chatId, `⛔ ${check.reason}\n\n${this.formatQuotaBlock(check.summary, actor.tier)}`);
      return;
    }

    const runner = this.deps.getRunnerState();
    const queueMsg = runner.running
      ? "⏳ Une création est déjà en cours : votre demande a été ajoutée à la file d'attente..."
      : '⏳ Création en cours...';

    let username = '';
    let password = '';
    let server = 'auto';
    let chosenHost = this.getSelectedHost(chatId);
    const nonHostArgs: string[] = [];
    for (const arg of args) {
      const maybeHost = arg.includes('.') ? this.resolveHostArg(arg) : null;
      if (maybeHost) {
        chosenHost = maybeHost;
      } else {
        nonHostArgs.push(arg);
      }
    }
    if (nonHostArgs.length === 1 && ['usa', 'uk', 'mexico', 'auto'].includes(nonHostArgs[0].toLowerCase())) {
      server = nonHostArgs[0].toLowerCase();
    } else {
      if (nonHostArgs[0] && nonHostArgs[0] !== 'auto') username = nonHostArgs[0];
      if (nonHostArgs[1] && nonHostArgs[1] !== 'auto') password = nonHostArgs[1];
      if (nonHostArgs[2] && ['usa', 'uk', 'mexico', 'auto'].includes(nonHostArgs[2].toLowerCase())) {
        server = nonHostArgs[2].toLowerCase();
      }
    }

    const ownerCtx = this.buildCreationOwnerContext(chatId, actor, tgUsername, chosenHost);
    await this.sendMessage(chatId, queueMsg);
    this.deps.emitLog(
      'INFO',
      `[Telegram:${actor.tier}] Commande /create reçue (${ownerCtx.username}, chat ${chatId}, host ${chosenHost}).`,
      null,
      ownerCtx.id ?? null
    );

    const acc = await this.deps.autoCreateAndWait(username, password, server, ownerCtx);
    if (!acc) {
      await this.sendMessage(
        chatId,
        '❌ Échec de la création pour le moment. Veuillez réessayer dans un instant.'
      );
      return;
    }

    const updatedQuota = this.deps.getQuotaSummary({ role: actor.tier, user: actor.ybUser, chatId });
    await this.sendMessage(
      chatId,
      `${this.formatAccountSummary(acc, chosenHost)}\n\n📊 Quota : ${updatedQuota.dailyUsed}/${updatedQuota.dailyLimit <= 0 && actor.tier === 'admin' ? '∞' : updatedQuota.dailyLimit} aujourd'hui`
    );
    const safe = String(acc.full_username || acc.username || `ssh_${acc.id}`).replace(/[^\w-]/g, '_');
    const failedFormats: string[] = [];
    try {
      await this.sendDocument(
        chatId,
        `${safe}.npvs`,
        buildNpvsFromDanaelAccount(acc, chosenHost),
        `Config .npvs (${chosenHost})`
      );
    } catch (err: any) {
      failedFormats.push('.npvs');
      this.deps.emitLog('WARNING', `[Telegram] Envoi .npvs échoué (${chatId}) : ${err?.message || err}`);
    }
    try {
      await this.sendDocument(
        chatId,
        `${safe}.dark`,
        buildDarkFromDanaelAccount(acc, chosenHost),
        `Config .dark (${chosenHost})`
      );
    } catch (err: any) {
      failedFormats.push('.dark');
      this.deps.emitLog('WARNING', `[Telegram] Envoi .dark échoué (${chatId}) : ${err?.message || err}`);
    }
    if (failedFormats.length) {
      await this.sendMessage(
        chatId,
        `⚠️ Envoi pièce jointe (${failedFormats.join(', ')}) interrompu. Récupérez vos fichiers directement avec :\n/npvs ${acc.id}\n/dark ${acc.id}`
      ).catch(() => {});
    }
    await this.sendVpnImportCodes(chatId, acc, chosenHost);
  }

  private async executeCreateLoopCommand(
    chatId: string,
    actor: TelegramActorResolution,
    args: string[],
    tgUsername?: string
  ): Promise<void> {
    if (actor.tier === 'public') {
      await this.sendMessage(chatId, '⛔ La boucle multi-comptes est réservée à l’administrateur et aux adjoints.');
      return;
    }
    const upfront = this.deps.checkCreationAllowed({
      role: actor.tier,
      user: actor.ybUser,
      chatId,
      channel: 'telegram',
    });
    if (!upfront.ok) {
      await this.sendMessage(chatId, `⛔ ${upfront.reason}\n\n${this.formatQuotaBlock(upfront.summary, actor.tier)}`);
      return;
    }

    let count = 3;
    let server = 'auto';
    let chosenHost = this.getSelectedHost(chatId);
    for (const raw of args) {
      const arg = raw.trim();
      if (!arg) continue;
      if (/^\d+$/.test(arg)) {
        count = Math.max(1, Math.min(5, Number(arg)));
      } else if (['usa', 'uk', 'mexico', 'auto'].includes(arg.toLowerCase())) {
        server = arg.toLowerCase();
      } else if (arg.includes('.')) {
        const maybeHost = this.resolveHostArg(arg);
        if (maybeHost) chosenHost = maybeHost;
      }
    }

    const ownerCtx = this.buildCreationOwnerContext(chatId, actor, tgUsername, chosenHost);
    await this.sendMessage(
      chatId,
      `🔁 Boucle multi-comptes démarrée : ${count} compte(s) SSH (${server.toUpperCase()} · Host ${chosenHost}).`
    );

    let created = 0;
    for (let i = 0; i < count; i++) {
      const iterGate = this.deps.checkCreationAllowed({
        role: actor.tier,
        user: actor.ybUser,
        chatId,
        channel: 'telegram',
      });
      if (!iterGate.ok) {
        await this.sendMessage(chatId, `⛔ Boucle arrêtée (${created}/${count} créé(s)) : ${iterGate.reason}`);
        break;
      }
      const acc = await this.deps.autoCreateAndWait('', '', server, ownerCtx);
      if (!acc) {
        await this.sendMessage(chatId, `⚠️ Boucle interrompue à l’étape ${i + 1}/${count} (aucun proxy vierge ou erreur réseau).`);
        break;
      }
      created += 1;
      await this.sendMessage(
        chatId,
        `🔁 [${created}/${count}]\n${this.formatAccountSummary(acc, chosenHost)}`
      );
      const safe = String(acc.full_username || acc.username || `ssh_${acc.id}`).replace(/[^\w-]/g, '_');
      await this.sendDocument(chatId, `${safe}.npvs`, buildNpvsFromDanaelAccount(acc, chosenHost), `Config .npvs (${chosenHost})`).catch(() => {});
      await this.sendDocument(chatId, `${safe}.dark`, buildDarkFromDanaelAccount(acc, chosenHost), `Config .dark (${chosenHost})`).catch(() => {});
      await this.sendVpnImportCodes(chatId, acc, chosenHost);
    }

    const updatedQuota = this.deps.getQuotaSummary({ role: actor.tier, user: actor.ybUser, chatId });
    await this.sendMessage(
      chatId,
      `✅ Boucle terminée : ${created}/${count} compte(s) SSH créé(s).\n📊 Quota du jour : ${updatedQuota.dailyUsed}/${updatedQuota.dailyLimit <= 0 && actor.tier === 'admin' ? '∞' : updatedQuota.dailyLimit}`
    );
  }

  private resolvePublicBaseUrlForCodes(): string {
    if (this.observedPublicBaseUrl) return this.observedPublicBaseUrl;
    const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envUrl) return envUrl;
    if (this.webhookUrl) return this.webhookUrl.replace(/\/api\/telegram\/webhook$/, '');
    return '';
  }

  private resolveAppUdpTarget(): {
    host: string;
    port: number;
    zivpnPort: number;
    zivpnObfs: string;
    isCloudRunProxy: boolean;
    vpsConfigured: boolean;
    hopping: string;
    startPort: number;
    endPort: number;
    senderCounter: number;
    receiverCounter: number;
  } {
    const baseUrl = this.resolvePublicBaseUrlForCodes();
    let reqHost = '';
    if (baseUrl) {
      try {
        reqHost = new URL(baseUrl).hostname;
      } catch {
        reqHost = baseUrl.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
      }
    }
    const info = this.deps.getUdpServerInfo?.(reqHost);
    return {
      host: info?.host || reqHost || 'localhost',
      port: info?.udpPort || 41234,
      zivpnPort: info?.zivpnPort || 5667,
      zivpnObfs: info?.zivpnObfs || 'zivpn',
      isCloudRunProxy: Boolean(info?.isCloudRunProxy),
      vpsConfigured: Boolean(info?.vpsConfigured),
      hopping: info?.portHopping || '6000-19999',
      startPort: info?.defaultStartPort || 6000,
      endPort: info?.defaultEndPort || 19999,
      senderCounter: info?.defaultSenderCounter || 1,
      receiverCounter: info?.defaultReceiverCounter || 1,
    };
  }

  private async executeCreateZivpnCommand(
    chatId: string,
    actor: TelegramActorResolution,
    args: string[],
    tgUsername?: string
  ): Promise<void> {
    if (!this.deps.generateHysteria) {
      await this.sendMessage(chatId, '⚠️ Générateur ZIVPN UDP indisponible.');
      return;
    }
    const srv = this.resolveAppUdpTarget();
    let password = '';
    let host = srv.host;
    let hostExplicit = false;
    let port = srv.zivpnPort;
    let startPort = srv.startPort;
    let endPort = srv.endPort;
    let expiresDate: string | undefined;
    let expiresDays: number | undefined;

    for (const raw of args) {
      const arg = raw.trim();
      if (!arg) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
        expiresDate = arg;
      } else if (/^(\d{1,3})[djDJ]$/.test(arg)) {
        expiresDays = Math.max(1, Math.min(365, Number(arg.slice(0, -1))));
      } else if (/^(\d{1,5})-(\d{1,5})$/.test(arg)) {
        const [, aStr, bStr] = arg.match(/^(\d{1,5})-(\d{1,5})$/) || [];
        const a = Number(aStr);
        const b = Number(bStr);
        if (a >= 1 && b <= 65535 && a <= b) {
          startPort = a;
          endPort = b;
        }
      } else if (/^\d+$/.test(arg)) {
        const p = Number(arg);
        if (p >= 1 && p <= 365 && password && !expiresDays && !expiresDate && p !== 80 && p !== 443) {
          expiresDays = p;
        } else if (p >= 1 && p <= 65535) {
          port = p;
        }
      } else if (arg.includes('.') && isValidHostname(arg)) {
        host = normalizeSshHost(arg);
        hostExplicit = true;
      } else if (!password) {
        password = arg;
      }
    }

    const ownerName =
      actor.ybUser?.username || (tgUsername ? `@${tgUsername}` : `tg_${chatId}`);
    const rec = this.deps.generateHysteria({
      name: `ZIVPN-${password || ownerName}`,
      protocolMode: 'zivpn',
      serverHost: host,
      port,
      password: password || undefined,
      startPort,
      endPort,
      expiresDays,
      expiresDate,
      owner: {
        id: actor.ybUser?.id ?? actor.pubUser?.webUserId ?? null,
        username: ownerName,
        role: actor.tier,
      },
    });

    const pwd = rec.password || rec.authPassword;
    const expStr =
      rec.expiresDate ||
      new Date(rec.expiresAt || Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
    const rangeStr = rec.portHopping || `${startPort}-${endPort}`;
    const lines = [
      '✅ TUNNEL ZIVPN CRÉÉ',
      '━━━━━━━━━━━━━━━━━━',
      `🔑 Mot de passe: ${pwd}`,
      `📅 Expire: ${expStr}`,
      `🌐 Serveur: ${rec.serverHost}:${rec.port}`,
      `🔌 Ports UDP: ${rangeStr}`,
      '',
      `🔐 OBFS Key: ${srv.zivpnObfs} · Compte suivi: ${rec.username}`,
      !hostExplicit && srv.isCloudRunProxy
        ? '⚠️ Étape 1 requise : configurez d’abord l’IP/Domaine de votre VPS UDP dans le panel Web (Configs → Étape 1 : Serveur UDP) avant de définir les ports.'
        : '📱 Dans ZIVPN : activez UDP Tunnel puis saisissez Serveur / Mot de passe / Ports UDP ci-dessus (ou importez le fichier .ziv).',
      '',
      '🔗 Lien ZIVPN :',
      rec.zivpnUri || rec.uri,
    ].filter(Boolean);

    await this.sendMessage(chatId, lines.join('\n'));
    const safe = rec.name.replace(/[^\w-]/g, '_') || `zivpn_${rec.id}`;
    await this.sendDocument(chatId, `${safe}.ziv`, rec.clientJson, `Config ZIVPN (.ziv) · ${rec.serverHost}:${rec.port}`).catch(() => {});
  }

  private async executeCreateUdpCommand(
    chatId: string,
    actor: TelegramActorResolution,
    args: string[],
    tgUsername?: string
  ): Promise<void> {
    if (!this.deps.generateHysteria) {
      await this.sendMessage(chatId, '⚠️ Générateur UDP Custom indisponible.');
      return;
    }
    if (args[0] && ['zivpn', 'ziv'].includes(args[0].trim().toLowerCase())) {
      await this.executeCreateZivpnCommand(chatId, actor, args.slice(1), tgUsername);
      return;
    }
    const srv = this.resolveAppUdpTarget();
    let username = '';
    let password = '';
    let port = srv.port;
    let host = srv.host;
    let hostExplicit = false;
    let startPort = srv.startPort;
    let endPort = srv.endPort;
    let expiresDate: string | undefined;
    let expiresDays: number | undefined;

    for (const raw of args) {
      const arg = raw.trim();
      if (!arg) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
        expiresDate = arg;
      } else if (/^(\d{1,3})[djDJ]$/.test(arg)) {
        expiresDays = Math.max(1, Math.min(365, Number(arg.slice(0, -1))));
      } else if (/^(\d{1,5})-(\d{1,5})$/.test(arg)) {
        const [, aStr, bStr] = arg.match(/^(\d{1,5})-(\d{1,5})$/) || [];
        const a = Number(aStr);
        const b = Number(bStr);
        if (a >= 1 && b <= 65535 && a <= b) {
          startPort = a;
          endPort = b;
        }
      } else if (/^\d+$/.test(arg)) {
        const p = Number(arg);
        if (p >= 1 && p <= 365 && username && password && !expiresDays && !expiresDate && p !== 80 && p !== 443) {
          expiresDays = p;
        } else if (p >= 1 && p <= 65535) {
          port = p;
        }
      } else if (arg.includes('.') && isValidHostname(arg)) {
        host = normalizeSshHost(arg);
        hostExplicit = true;
      } else if (!username) {
        username = arg;
      } else if (!password) {
        password = arg;
      }
    }

    const ownerName =
      actor.ybUser?.username || (tgUsername ? `@${tgUsername}` : `tg_${chatId}`);
    const rec = this.deps.generateHysteria({
      name: `UDP-${username || ownerName}`,
      protocolMode: 'udp_custom',
      serverHost: host,
      port,
      username: username || undefined,
      password: password || undefined,
      enableBinding: false,
      startPort,
      endPort,
      senderCounter: srv.senderCounter,
      receiverCounter: srv.receiverCounter,
      expiresDays,
      expiresDate,
      owner: {
        id: actor.ybUser?.id ?? actor.pubUser?.webUserId ?? null,
        username: ownerName,
        role: actor.tier,
      },
    });

    const expStr =
      rec.expiresDate ||
      new Date(rec.expiresAt || Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
    const lines = [
      '🌐 Compte UDP Request (Custom server) créé (séparé de SSH)',
      '• UDP Request Type : Custom server',
      `• Enable Binding : ${rec.enableBinding ? 'ON' : 'OFF'}`,
      `• Server IP : ${rec.serverHost}`,
      `• Username : ${rec.username}`,
      `• Password : ${rec.password || rec.authPassword}`,
      `• Start Port (1-65535) : ${rec.startPort ?? 6000}`,
      `• End Port (1-65535) : ${rec.endPort ?? 19999}`,
      `• Sender Counter (1-255) : ${rec.senderCounter ?? 1}`,
      `• Receiver Counter (1-255) : ${rec.receiverCounter ?? 1}`,
      `• Port UDP écoute serveur : ${rec.port} · MTU ${rec.udpMtu || 1400}`,
      `• Expire : ${expStr}`,
      `• Compatibilité ZIVPN : ${rec.serverHost}:${srv.zivpnPort} · Mot de passe ${rec.password || rec.authPassword}`,
      '',
      !hostExplicit && srv.isCloudRunProxy
        ? '⚠️ Étape 1 requise : configurez d’abord l’IP/Domaine de votre VPS UDP dans le panel Web (Configs → Étape 1 : Serveur UDP) et exécutez l’installeur VPS pour activer l’UDP réel.'
        : 'ℹ️ Serveur VPS UDP configuré et prêt pour UDP Request & ZIVPN.',
      '',
      '🔗 URI UDP Custom (copier / importer) :',
      rec.udpCustomUri || rec.uri,
      rec.offlineCode ? `\n📲 Code App YoungBoy VPN (Android / iPhone) :\n${rec.offlineCode}` : '',
    ].filter(Boolean);

    await this.sendMessage(chatId, lines.join('\n'));
    const safe = rec.name.replace(/[^\w-]/g, '_') || `udp_${rec.id}`;
    await this.sendDocument(chatId, `${safe}.json`, rec.clientJson, `Config UDP Custom (${rec.serverHost}:${rec.port})`).catch(() => {});
    await this.sendDocument(chatId, `${safe}.ziv`, rec.clientJson, `Config ZIVPN (.ziv) · ${rec.serverHost}`).catch(() => {});
  }

  private async sendVpnImportCodes(chatId: string, acc: any, chosenHost: string): Promise<void> {
    const expiresAt = Number(acc.expires_at_ms || Date.now() + RETENTION_DAYS * 86_400_000);
    const onlineCode = buildOnlineImportCode({
      accountId: Number(acc.id),
      ownerId: acc.owner_id != null ? Number(acc.owner_id) : undefined,
      serverUrl: this.resolvePublicBaseUrlForCodes(),
      expiresAt,
    });
    const offlineCode = buildOfflineImportCodeFromAccount(acc, chosenHost);
    const msg = [
      `📲 Codes YoungBoy VPN App (#${acc.id} · ${chosenHost})`,
      '',
      '🌐 Code Online (synchro serveur + Smart Server) :',
      onlineCode,
      '',
      '📴 Code Hors-Ligne (import direct sans Internet) :',
      offlineCode,
      '',
      'Copiez l’un des codes dans YoungBoy VPN (Android / iPhone) → Importer, ou importez directement le fichier .npvs / .dark.',
    ].join('\n');
    await this.sendMessage(chatId, msg, {
      inline_keyboard: [
        [
          { text: '📁 .npvs', callback_data: `exp_npvs:${acc.id}` },
          { text: '📁 .dark', callback_data: `exp_dark:${acc.id}` },
        ],
      ],
    }).catch(() => {});
  }

  private async sendHelpForActor(chatId: string, actor: TelegramActorResolution): Promise<void> {
    const curHost = this.getSelectedHost(chatId);
    const pubSettings = this.deps.getPublicSettings();
    const roleName =
      actor.tier === 'admin'
        ? 'Administrateur Principal'
        : actor.tier === 'adjoint'
          ? `Adjoint (${actor.ybUser?.username})`
          : 'Utilisateur Public';

    const lines = [
      '🤖 YoungBoy Engine Bot',
      `👤 Niveau d'accès : ${roleName}`,
      `🛰️ SSH Host actif : ${curHost}`,
      '',
      'Commandes SSH (Danael) :',
      '/create [user] [pass] [auto|usa|uk|mexico] [host] — Créer un compte SSH + .npvs / .dark',
      '/accounts — Voir vos comptes SSH actifs (conservés 4j)',
      '/npvs [id] [host] — Exporter en .npvs (NPV Tunnel)',
      '/dark [id] [host] — Exporter en .dark (DarkTunnel)',
      '/code [id] [host] — Générer Code Online + Hors-Ligne (App VPN)',
      '/host [1|2|3|domaine] — Choisir le SSH Host (m.batch.com, pagnol, peddygist)',
      '',
      'Serveur UDP de l’App & ZIVPN (séparé de SSH) :',
      '/udp [user] [pass] [port|start-end] [host] [jours|YYYY-MM-DD] — Créer un compte UDP Request (Custom server)',
      '/zivpn [motdepasse] [jours|YYYY-MM-DD] [host] [port] [start-end] — Créer un tunnel ZIVPN (.ziv)',
      '/udplist — Voir vos utilisateurs UDP Custom & ZIVPN actifs',
      '/hysteria [host] [port] [v2|v1] — Générer une config Hysteria v1/v2',
      '📊 Consommation & Quotas :',
      '/conso [compte] — Consommation totale, du jour, du mois et tendance 7j',
      '/rapport [on|off] — Rapport journalier automatique',
      '',
      '🌐 Autres :',
      '/quota — Voir vos quotas et limites personnels',
      pubSettings.publicWebEnabled || actor.tier !== 'public'
        ? '/web — Obtenir vos identifiants personnels pour l’interface Web'
        : '',
      '/myid — Afficher votre Chat ID et rôle',
    ].filter(Boolean);

    if (actor.tier === 'adjoint' || actor.tier === 'admin') {
      lines.push(
        '',
        '🔁 Boucle & Supervision Temps Réel (Admin & Adjoints) :',
        '/loop [1..5] [auto|usa|uk|mexico] [host] — Boucle de création SSH',
        '/status — État général du serveur & récepteur UDP',
        '/users [connected|disconnected|blocked] — Comptes SSH & statuts réels',
        '/online — Comptes actuellement connectés',
        '/check <utilisateur> — État détaillé, sessions & conso d’un compte',
        '/top [jour|mois|total] — Top 10 des plus gros consommateurs',
        '/server — État des serveurs autorisés',
        '/sessions — Sessions actives en cours',
        '/block <utilisateur> [raison] · /unblock <utilisateur>',
        '/limit <utilisateur> <Mo|0> — Plafond conso données (auto-blocage)'
      );
    }

    if (actor.tier === 'admin') {
      lines.push(
        '/proxies — État du pool de proxys & découverte',
        '',
        '🔐 Commandes Administrateur :',
        '/admin — Panneau admin interactif (créer & gérer adjoints)',
        '/adjoints — Lister et gérer les adjoints',
        '/add_adjoint [user] [pass] [quotaJour] [maxActifs] [tgChatId] — Créer un adjoint (assistant ou 1 ligne)',
        '/link_adjoint <user|id> <tgChatId|none>',
        '/set_adjoint_quota <user|id> <quotaJour> [maxActifs]',
        '/suspend_adjoint <user|id> · /activate_adjoint <user|id> · /del_adjoint <user|id>',
        '/public_toggle <on|off> — Activer/couper le bot public',
        '/public_quota <quotaJour> <maxActifs> [cooldownSec] [spamMax15s]',
        '/public_users — Lister les utilisateurs publics',
        '/set_user_quota <chatId> <quotaJour|default> [maxActifs|default]',
        '/suspend <chatId> · /unsuspend <chatId>',
        '/audit — Voir les dernières actions admin',
        '/purge — Purger comptes & configs > 4 jours'
      );
    }

    await this.sendMessage(chatId, lines.join('\n'), this.personalMenuKeyboard(actor.tier, curHost));
  }

  async handleUpdate(update: any): Promise<void> {
    if (update?.callback_query) {
      const cq = update.callback_query;
      const cqChatId = String(cq.message?.chat?.id || cq.from?.id || '');
      const cqData = String(cq.data || '');
      if (!cqChatId) return;

      const actor = this.deps.resolveActor(cqChatId, this.isAdminChat(cqChatId), {
        username: cq.from?.username,
        firstName: cq.from?.first_name,
      });

      if (actor.suspended) {
        await this.callApi('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '⛔ Votre accès a été suspendu par l’administrateur.',
          show_alert: true,
        }).catch(() => {});
        return;
      }

      const pubSettings = this.deps.getPublicSettings();
      if (actor.tier === 'public' && !pubSettings.publicBotEnabled) {
        await this.callApi('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '⛔ Mode public temporairement désactivé.',
          show_alert: true,
        }).catch(() => {});
        return;
      }

      const spam = this.deps.checkSpam(cqChatId, actor.tier);
      if (!spam.allowed) {
        await this.callApi('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `⏳ Trop de requêtes. Patientez ${spam.retryAfterSec}s.`,
        }).catch(() => {});
        return;
      }

      if (cqData.startsWith('set_host:')) {
        const chosen = this.setSelectedHost(cqChatId, cqData.slice('set_host:'.length));
        await this.callApi('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `SSH Host sélectionné : ${chosen}`,
        }).catch(() => {});
        if (cq.message?.chat?.id && cq.message?.message_id) {
          await this.callApi('editMessageText', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            text: `🛰️ SSH Host actif pour vos exports .npvs / .dark :\n• ${chosen}\n\nChoisissez une constante ci-dessous :`,
            reply_markup: this.hostKeyboard(chosen),
          }).catch(() => {});
        }
        return;
      }

      if (cqData.startsWith('exp_npvs:') || cqData.startsWith('exp_dark:')) {
        const isNpvs = cqData.startsWith('exp_npvs:');
        const reqId = Number(cqData.split(':')[1] || 0);
        const scoped = this.filterAccountsForActor(this.deps.listAccounts(300), cqChatId, actor);
        const acc = scoped.find((a) => Number(a.id) === reqId) || scoped[0];
        await this.callApi('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: acc ? `Envoi ${isNpvs ? '.npvs' : '.dark'}...` : 'Compte introuvable',
        }).catch(() => {});
        if (acc) {
          const chosenHost = this.getSelectedHost(cqChatId);
          const content = isNpvs
            ? buildNpvsFromDanaelAccount(acc, chosenHost)
            : buildDarkFromDanaelAccount(acc, chosenHost);
          const filename = `${String(acc.full_username || `ssh_${acc.id}`).replace(/[^\w-]/g, '_')}.${isNpvs ? 'npvs' : 'dark'}`;
          await this.sendDocument(cqChatId, filename, content, `Config .${isNpvs ? 'npvs' : 'dark'} (${chosenHost})`).catch(() => {});
        }
        return;
      }

      if (cqData === 'conso_list') {
        await this.callApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Consommation actualisée' }).catch(() => {});
        const view = this.buildUsageListView(cqChatId, actor);
        if (cq.message?.chat?.id && cq.message?.message_id) {
          await this.callApi('editMessageText', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            text: view.text,
            reply_markup: view.replyMarkup,
          }).catch(async () => {
            await this.sendMessage(cqChatId, view.text, view.replyMarkup);
          });
        } else {
          await this.sendMessage(cqChatId, view.text, view.replyMarkup);
        }
        return;
      }

      if (cqData.startsWith('conso_ref:') || cqData.startsWith('conso_7d:')) {
        const show7 = cqData.startsWith('conso_7d:');
        const target = cqData.slice(show7 ? 'conso_7d:'.length : 'conso_ref:'.length);
        const detail = this.deps.getUsageDetail?.(actor.ybUser || null, target, actor.tier, cqChatId);
        await this.callApi('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: detail ? (show7 ? 'Historique 7 jours' : 'Compteurs actualisés') : 'Compte introuvable',
        }).catch(() => {});
        if (!detail) {
          await this.sendMessage(cqChatId, `⛔ Compte « ${target} » introuvable ou accès refusé.`);
          return;
        }
        const view = this.buildUsageDetailView(detail, actor.tier, show7);
        if (cq.message?.chat?.id && cq.message?.message_id) {
          await this.callApi('editMessageText', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            text: view.text,
            reply_markup: view.replyMarkup,
          }).catch(async () => {
            await this.sendMessage(cqChatId, view.text, view.replyMarkup);
          });
        } else {
          await this.sendMessage(cqChatId, view.text, view.replyMarkup);
        }
        return;
      }

      if (cqData.startsWith('conso_rst_ask:')) {
        if (actor.tier !== 'admin') {
          await this.callApi('answerCallbackQuery', {
            callback_query_id: cq.id,
            text: '⛔ Réservé à l’administrateur principal.',
            show_alert: true,
          }).catch(() => {});
          return;
        }
        const target = cqData.slice('conso_rst_ask:'.length);
        await this.callApi('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
        const confirmText = `♻️ Confirmer la remise à zéro des compteurs de consommation pour « ${target} » ?\n(Total, jour, mois et historique de sessions seront remis à 0 et un éventuel blocage quota sera levé.)`;
        const confirmMarkup = {
          inline_keyboard: [
            [
              { text: '✅ Oui, remettre à zéro', callback_data: `conso_rst_ok:${target}` },
              { text: '❌ Annuler', callback_data: `conso_ref:${target}` },
            ],
          ],
        };
        if (cq.message?.chat?.id && cq.message?.message_id) {
          await this.callApi('editMessageText', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            text: confirmText,
            reply_markup: confirmMarkup,
          }).catch(async () => {
            await this.sendMessage(cqChatId, confirmText, confirmMarkup);
          });
        } else {
          await this.sendMessage(cqChatId, confirmText, confirmMarkup);
        }
        return;
      }

      if (cqData.startsWith('conso_rst_ok:')) {
        if (actor.tier !== 'admin') {
          await this.callApi('answerCallbackQuery', {
            callback_query_id: cq.id,
            text: '⛔ Action réservée à l’administrateur.',
            show_alert: true,
          }).catch(() => {});
          return;
        }
        const target = cqData.slice('conso_rst_ok:'.length);
        const actorName = actor.ybUser?.username || `tg_admin_${cqChatId}`;
        const updated = this.deps.resetUsageAccount?.(target, actorName);
        await this.callApi('answerCallbackQuery', {
          callback_query_id: cq.id,
          text: updated ? `Compteurs remis à zéro (${target})` : 'Compte introuvable',
        }).catch(() => {});
        if (!updated) {
          await this.sendMessage(cqChatId, `❌ Compte « ${target} » introuvable.`);
          return;
        }
        const detail = this.deps.getUsageDetail?.(actor.ybUser || null, updated.sshUsername || target, actor.tier, cqChatId);
        if (detail && cq.message?.chat?.id && cq.message?.message_id) {
          const view = this.buildUsageDetailView(detail, actor.tier, false);
          await this.callApi('editMessageText', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            text: `✅ Compteurs remis à zéro.\n\n${view.text}`,
            reply_markup: view.replyMarkup,
          }).catch(() => {});
        } else {
          await this.sendMessage(cqChatId, `✅ Compteurs de consommation remis à zéro pour ${updated.sshUsername || target}.`);
        }
        return;
      }

      if (cqData.startsWith('menu:')) {
        const action = cqData.slice('menu:'.length);
        await this.callApi('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
        if (action === 'host') {
          const curHost = this.getSelectedHost(cqChatId);
          await this.sendMessage(
            cqChatId,
            `🛰️ SSH Host actif : ${curHost}\nChoisissez une constante ci-dessous :`,
            this.hostKeyboard(curHost)
          );
          return;
        }
        if (action === 'quota') {
          const q = this.deps.getQuotaSummary({ role: actor.tier, user: actor.ybUser, chatId: cqChatId });
          await this.sendMessage(cqChatId, this.formatQuotaBlock(q, actor.tier));
          return;
        }
        if (action === 'accounts') {
          const own = this.filterAccountsForActor(this.deps.listAccounts(200), cqChatId, actor).slice(0, 10);
          if (!own.length) {
            await this.sendMessage(cqChatId, 'Aucun compte enregistré pour votre espace. Appuyez sur Créer SSH ou envoyez /create.');
            return;
          }
          const curHost = this.getSelectedHost(cqChatId);
          const lines = own.map(
            (a) => `#${a.id} · ${a.full_username} | MdP: ${a.password} | ${a.server_address || ''} | Exp: ${a.expires_at || '4j'}`
          );
          lines.push(`\nSSH Host actif : ${curHost} · Exporter : /npvs <id> ou /dark <id>`);
          await this.sendMessage(cqChatId, lines.join('\n'));
          return;
        }
        if (action === 'create') {
          await this.executeCreateCommand(cqChatId, actor, [], cq.from?.username);
          return;
        }
        if (action === 'create_udp') {
          await this.executeCreateUdpCommand(cqChatId, actor, [], cq.from?.username);
          return;
        }
        if (action === 'create_zivpn') {
          await this.executeCreateZivpnCommand(cqChatId, actor, [], cq.from?.username);
          return;
        }
        if (action === 'udplist') {
          const list = (this.deps.listUdpConfigs?.(actor.ybUser || null, actor.tier) || []).slice(0, 10);
          if (!list.length) {
            await this.sendMessage(cqChatId, 'Aucun compte UDP/ZIVPN créé. Envoyez /udp ou /zivpn.');
            return;
          }
          const lines = [
            `📡 Vos comptes UDP Custom & ZIVPN (${list.length}) :`,
            ...list.map((h) => {
              const tag = h.protocolMode === 'zivpn' ? '[ZIVPN]' : '[UDP]';
              return `• ${tag} ${h.username || 'yb-udp'} | MdP: ${h.password || h.authPassword} | ${h.serverHost}:${h.port} (${h.startPort ?? 6000}-${h.endPort ?? 19999})`;
            }),
          ];
          await this.sendMessage(cqChatId, lines.join('\n'));
          return;
        }
        if (action === 'web') {
          if (cq.message?.chat?.type !== 'private') {
            await this.sendMessage(cqChatId, '🔐 Pour votre sécurité, envoyez /web en message privé au bot.');
            return;
          }
          try {
            if (actor.tier === 'admin' || actor.tier === 'adjoint') {
              const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
              await this.sendMessage(
                cqChatId,
                `🌐 Connectez-vous avec votre compte ${actor.tier.toUpperCase()} (${actor.ybUser?.username || 'admin'})${appUrl ? ` sur ${appUrl}` : ''}.`
              );
            } else {
              const creds = this.deps.issuePublicWebAccess(cqChatId, {
                username: cq.from?.username,
                firstName: cq.from?.first_name,
              });
              const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
              await this.sendMessage(
                cqChatId,
                [
                  '🌐 Votre accès personnel à l’interface Web est prêt :',
                  appUrl ? `• URL : ${appUrl}` : '',
                  `• Identifiant : ${creds.username}`,
                  `• Mot de passe : ${creds.password}`,
                  '',
                  '⚠️ Ce mot de passe n’est affiché qu’une seule fois (stocké chiffré). Refaites /web pour en générer un nouveau.',
                ]
                  .filter(Boolean)
                  .join('\n')
              );
            }
          } catch (err: any) {
            await this.sendMessage(cqChatId, `⛔ ${err?.message || err}`);
          }
          return;
        }
        if (action === 'home') {
          await this.sendHelpForActor(cqChatId, actor);
          return;
        }
        if (action === 'admin') {
          if (actor.tier !== 'admin') {
            await this.sendMessage(cqChatId, '⛔ Accès réservé à l’administrateur principal.');
            return;
          }
          await this.sendAdminPanel(cqChatId);
          return;
        }
      }

      if (cqData.startsWith('admin:') || cqData.startsWith('adj_toggle:')) {
        await this.callApi('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
        if (actor.tier !== 'admin') {
          await this.sendMessage(cqChatId, '⛔ Action réservée à l’administrateur principal.');
          return;
        }
        try {
          if (cqData === 'admin:add_adjoint') {
            await this.startAdjointWizard(cqChatId);
            return;
          }
          if (cqData === 'admin:adjoints') {
            await this.sendAdjointsList(cqChatId);
            return;
          }
          if (cqData === 'admin:cancel_wizard') {
            this.adminWizard.delete(cqChatId);
            await this.sendMessage(cqChatId, '❌ Création d’adjoint annulée.', this.adminPanelKeyboard());
            return;
          }
          if (cqData === 'admin:gen_adj_pass') {
            const state = this.adminWizard.get(cqChatId);
            if (!state || !state.username) {
              await this.sendMessage(cqChatId, '⏳ Session expirée. Appuyez sur "➕ Créer un adjoint" pour recommencer.');
              return;
            }
            state.password = this.generateSecureAdjointPassword();
            state.generatedPassword = true;
            await this.promptAdjointQuotasStep(cqChatId, state);
            return;
          }
          if (cqData.startsWith('admin:adj_quota:')) {
            const state = this.adminWizard.get(cqChatId);
            if (!state || !state.username || !state.password) {
              await this.sendMessage(cqChatId, '⏳ Session expirée. Appuyez sur "➕ Créer un adjoint" pour recommencer.');
              return;
            }
            const [, , dStr, mStr] = cqData.split(':');
            state.maxDailyCreations = Number(dStr) || 20;
            state.maxActiveConfigs = Number(mStr) || 50;
            await this.promptAdjointTelegramStep(cqChatId, state);
            return;
          }
          if (cqData === 'admin:skip_adj_tg') {
            const state = this.adminWizard.get(cqChatId);
            if (!state) {
              await this.sendMessage(cqChatId, '⏳ Session expirée.');
              return;
            }
            await this.finalizeAdjointWizard(cqChatId, actor, state);
            return;
          }
          if (cqData.startsWith('adj_toggle:')) {
            const adjId = Number(cqData.slice('adj_toggle:'.length));
            const target = this.deps.listAdjoints().find((u) => u.id === adjId);
            if (!target) {
              await this.sendMessage(cqChatId, '❌ Adjoint introuvable.');
              return;
            }
            const adminActor = {
              id: actor.ybUser?.id ?? null,
              username: actor.ybUser?.username || `tg_admin_${cqChatId}`,
              telegramChatId: cqChatId,
            };
            this.deps.updateAdjoint(adjId, { active: !target.active }, adminActor);
            await this.sendAdjointsList(cqChatId);
            return;
          }
          if (cqData === 'admin:public_users') {
            const users = this.deps.listPublicUsers().slice(0, 20);
            if (!users.length) {
              await this.sendMessage(cqChatId, 'Aucun utilisateur public enregistré pour le moment.', this.adminPanelKeyboard());
              return;
            }
            const lines = [
              `🌐 Utilisateurs publics (${users.length} affichés) :`,
              ...users.map(
                (u) =>
                  `• ${u.chatId}${u.username ? ` (@${u.username})` : ''} — ${u.suspended ? '⛔ Suspendu' : '✅ Actif'} · ${u.creationsToday}/${u.effectiveDailyQuota}/j · Total ${u.totalCreations}`
              ),
            ];
            await this.sendMessage(cqChatId, lines.join('\n'), this.adminPanelKeyboard());
            return;
          }
          if (cqData === 'admin:audit') {
            const logs = this.deps.listAuditLogs(12);
            if (!logs.length) {
              await this.sendMessage(cqChatId, 'Aucune action administrative enregistrée.', this.adminPanelKeyboard());
              return;
            }
            const lines = [
              '📜 Dernières opérations administratives :',
              ...logs.map(
                (l) => `• ${new Date(l.ts).toLocaleString('fr-FR')} [${l.actorName}] ${l.action} → ${l.target} (${l.detail})`
              ),
            ];
            await this.sendMessage(cqChatId, lines.join('\n'), this.adminPanelKeyboard());
            return;
          }
          if (cqData === 'admin:purge') {
            const adminActor = {
              id: actor.ybUser?.id ?? null,
              username: actor.ybUser?.username || `tg_admin_${cqChatId}`,
              telegramChatId: cqChatId,
            };
            const res = this.deps.purgeAllExpired(adminActor.username);
            const total = res.profiles.length + res.accounts.length;
            await this.sendMessage(
              cqChatId,
              total
                ? `🧹 Purge terminée : ${res.accounts.length} compte(s) SSH et ${res.profiles.length} configuration(s) expirés (> ${RETENTION_DAYS} jours) supprimés.`
                : `✅ Aucun élément expiré (> ${RETENTION_DAYS} jours) à purger.`,
              this.adminPanelKeyboard()
            );
            return;
          }
        } catch (err: any) {
          await this.sendMessage(cqChatId, `❌ Erreur : ${err?.message || err}`);
        }
        return;
      }
      return;
    }

    const msg = update?.message || update?.edited_message;
    if (!msg || !msg.chat || typeof msg.text !== 'string') return;
    const chatId = String(msg.chat.id);
    const chatType = String(msg.chat.type || 'private');
    const text = msg.text.trim();
    const parts = text.split(/\s+/);
    const cmd = (parts[0] || '').split('@')[0].toLowerCase();

    const isEnvAdmin = this.isAdminChat(chatId);
    const actor = this.deps.resolveActor(chatId, isEnvAdmin, {
      username: msg.from?.username,
      firstName: msg.from?.first_name,
    });

    if (cmd === '/myid') {
      this.messagesHandled += 1;
      await this.sendMessage(
        chatId,
        [
          `🆔 Votre Chat ID Telegram : ${chatId}`,
          `• Niveau d'accès : ${actor.tier.toUpperCase()}`,
          `• Statut : ${actor.suspended ? 'Suspendu' : 'Actif'}`,
          actor.tier === 'adjoint' && actor.ybUser ? `• Compte adjoint lié : ${actor.ybUser.username}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      ).catch(() => {});
      return;
    }

    if (actor.suspended) {
      await this.sendMessage(
        chatId,
        `⛔ Votre accès (${chatId}) a été suspendu par l'administrateur.`
      ).catch(() => {});
      return;
    }

    const pubSettings = this.deps.getPublicSettings();
    if (actor.tier === 'public' && !pubSettings.publicBotEnabled) {
      await this.sendMessage(
        chatId,
        '⛔ Le mode semi-public est actuellement désactivé par l’administrateur.'
      ).catch(() => {});
      return;
    }

    const spam = this.deps.checkSpam(chatId, actor.tier);
    if (!spam.allowed) {
      if (spam.shouldWarn) {
        await this.sendMessage(
          chatId,
          `⏳ Protection anti-spam : trop de messages envoyés. Réessayez dans ${spam.retryAfterSec}s.`
        ).catch(() => {});
      }
      return;
    }

    this.messagesHandled += 1;

    try {
      if (cmd === '/cancel') {
        if (this.adminWizard.delete(chatId)) {
          await this.sendMessage(chatId, '❌ Création d’adjoint annulée.');
        } else {
          await this.sendMessage(chatId, 'Aucune opération en cours.');
        }
        return;
      }

      if (cmd.startsWith('/') && this.adminWizard.has(chatId)) {
        this.adminWizard.delete(chatId);
      }

      if (cmd === '/start' || cmd === '/help') {
        await this.sendHelpForActor(chatId, actor);
        return;
      }

      if (cmd === '/me' || cmd === '/quota') {
        const q = this.deps.getQuotaSummary({ role: actor.tier, user: actor.ybUser, chatId });
        const curHost = this.getSelectedHost(chatId);
        await this.sendMessage(
          chatId,
          `${this.formatQuotaBlock(q, actor.tier)}\n• SSH Host sélectionné : ${curHost}`,
          this.personalMenuKeyboard(actor.tier, curHost)
        );
        return;
      }

      if (cmd === '/web') {
        if (chatType !== 'private') {
          await this.sendMessage(chatId, '🔐 Envoyez /web en message privé au bot afin de protéger vos identifiants.');
          return;
        }
        const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
        if (actor.tier === 'admin' || actor.tier === 'adjoint') {
          await this.sendMessage(
            chatId,
            [
              `🌐 Votre compte ${actor.tier.toUpperCase()} : ${actor.ybUser?.username || 'admin'}`,
              appUrl ? `• Interface Web : ${appUrl}` : '',
              'Utilisez votre mot de passe personnel défini lors de la configuration.',
            ]
              .filter(Boolean)
              .join('\n')
          );
          return;
        }
        const creds = this.deps.issuePublicWebAccess(chatId, {
          username: msg.from?.username,
          firstName: msg.from?.first_name,
        });
        await this.sendMessage(
          chatId,
          [
            '🌐 Accès Web personnel généré :',
            appUrl ? `• URL : ${appUrl}` : '',
            `• Identifiant : ${creds.username}`,
            `• Mot de passe : ${creds.password}`,
            '',
            '⚠️ Gardez ce mot de passe secret (non conservé en clair). Refaites /web si besoin d’un nouveau mot de passe.',
          ]
            .filter(Boolean)
            .join('\n')
        );
        return;
      }

      if (cmd === '/host' || cmd === '/sshhost') {
        const arg = parts[1];
        if (!arg) {
          const curHost = this.getSelectedHost(chatId);
          await this.sendMessage(
            chatId,
            [
              `🛰️ SSH Host actif : ${curHost}`,
              '',
              'Hôtes disponibles :',
              ...SSH_HOST_PRESETS.map((h, i) => `${i + 1}. ${h}${h === curHost ? ' (actif)' : ''}`),
              '',
              'Cliquez sur un bouton ci-dessous ou envoyez /host <nom_ou_numero>.',
            ].join('\n'),
            this.hostKeyboard(curHost)
          );
          return;
        }
        const resolved = this.resolveHostArg(arg);
        if (!resolved) {
          await this.sendMessage(
            chatId,
            `❌ Hôte invalide. Choix rapides : ${SSH_HOST_PRESETS.join(', ')}`
          );
          return;
        }
        const saved = this.setSelectedHost(chatId, resolved);
        await this.sendMessage(
          chatId,
          `✅ SSH Host mis à jour : ${saved}\nLes prochains exports .npvs et .dark utiliseront ${saved}.`,
          this.hostKeyboard(saved)
        );
        return;
      }

      if (cmd === '/accounts') {
        const scoped = this.filterAccountsForActor(this.deps.listAccounts(200), chatId, actor).slice(0, 12);
        if (!scoped.length) {
          await this.sendMessage(chatId, 'Aucun compte enregistré dans votre espace. Utilisez /create pour en générer un.');
          return;
        }
        const curHost = this.getSelectedHost(chatId);
        const lines = scoped.map(
          (a) =>
            `#${a.id} · ${a.full_username} | MdP: ${a.password} | ${a.server_address || ''} | Exp: ${a.expires_at || '4j'}`
        );
        lines.push(`\nSSH Host actif : ${curHost} (/host pour changer)`);
        lines.push('Utilisez /npvs <id> ou /dark <id> pour recevoir le fichier prêt à importer.');
        await this.sendMessage(chatId, lines.join('\n'));
        return;
      }

      if (cmd === '/npvs' || cmd === '/dark' || cmd === '/code') {
        const scoped = this.filterAccountsForActor(this.deps.listAccounts(300), chatId, actor);
        if (!scoped.length) {
          await this.sendMessage(chatId, 'Aucun compte disponible dans votre espace.');
          return;
        }
        let reqId: number | null = null;
        let hostOverride: string | null = null;
        if (parts[1]) {
          if (/^\d+$/.test(parts[1])) {
            reqId = Number(parts[1]);
            if (parts[2]) hostOverride = this.resolveHostArg(parts[2]);
          } else {
            hostOverride = this.resolveHostArg(parts[1]);
          }
        }
        const chosenHost = hostOverride || this.getSelectedHost(chatId);
        const acc: DanaelAccountLike | undefined = reqId
          ? scoped.find((a) => Number(a.id) === reqId)
          : scoped[0];
        if (!acc) {
          await this.sendMessage(chatId, `⛔ Compte #${reqId} introuvable ou hors de votre espace.`);
          return;
        }
        if (cmd === '/code') {
          await this.sendVpnImportCodes(chatId, acc, chosenHost);
          return;
        }
        const isNpvs = cmd === '/npvs';
        const content = isNpvs
          ? buildNpvsFromDanaelAccount(acc, chosenHost)
          : buildDarkFromDanaelAccount(acc, chosenHost);
        const filename = `${acc.full_username.replace(/[^\w-]/g, '_')}.${isNpvs ? 'npvs' : 'dark'}`;
        await this.sendDocument(
          chatId,
          filename,
          content,
          `Configuration ${isNpvs ? 'NPV (.npvs)' : 'DarkTunnel (.dark)'} · ${acc.full_username} · Host: ${chosenHost}`
        );
        return;
      }

      if (cmd === '/create') {
        await this.executeCreateCommand(chatId, actor, parts.slice(1), msg.from?.username);
        return;
      }

      if (cmd === '/loop' || cmd === '/boucle') {
        await this.executeCreateLoopCommand(chatId, actor, parts.slice(1), msg.from?.username);
        return;
      }

      if (cmd === '/status') {
        if (actor.tier === 'public') {
          await this.sendMessage(chatId, '⛔ Commande réservée au personnel autorisé. Utilisez /quota.');
          return;
        }
        const runner = this.deps.getRunnerState();
        const curHost = this.getSelectedHost(chatId);
        const scopedAcc = this.filterAccountsForActor(this.deps.listAccounts(200), chatId, actor);
        const sup = this.deps.getSupervisionOverview?.(actor.ybUser || null, actor.tier, chatId);
        const usageList = this.deps.getUsageList?.(actor.ybUser || null, actor.tier, chatId);
        const supStats = sup?.stats;
        const supRecv = sup?.receiver;
        const onlineSrvCount = (sup?.servers || []).filter((s) => s.status === 'EN LIGNE').length;
        const supLines = supStats
          ? [
              `📡 Récepteur UDP : ${supRecv?.udpListening ? `En écoute :${supRecv.udpPort}` : `HTTP/Mobile actif (UDP :${supRecv?.udpPort || 41234})`}`,
              `🟢 Connectés : ${supStats.connectedCount} · 🔴 Déconnectés : ${supStats.disconnectedCount} · 🟡 Inconnus : ${supStats.unknownCount}`,
              `🔗 Sessions actives : ${supStats.activeSessionsCount} · ⛔ Bloqués : ${supStats.blockedCount}`,
              `📊 Trafic cumulé : ${formatFrenchBytes(usageList?.summary?.totalBytes ?? supStats.totalBytes)} (Auj. ${formatFrenchBytes(usageList?.summary?.todayBytes || 0)}) · Serveurs : ${onlineSrvCount}/${(sup?.servers || []).length}`,
            ]
          : [];

        if (actor.tier === 'admin') {
          const proxies = this.deps.listProxies();
          const avail = proxies.filter((p) => !p.restricted && p.status === 'Disponible').length;
          const yb = this.deps.getYbStats?.();
          await this.sendMessage(
            chatId,
            [
              `⚙️ Moteur : ${runner.running ? `Actif (${runner.current_step})` : 'Prêt (veille active)'}`,
              `🛰️ SSH Host sélectionné : ${curHost}`,
              `🌐 Proxys disponibles : ${avail} / ${proxies.length}`,
              `📦 Comptes SSH sauvegardés : ${scopedAcc.length}`,
              ...supLines,
              yb ? `🗂️ Configs : ${yb.profilesCount} · Adjoints : ${yb.adjointsCount} · Publics : ${yb.publicUsersCount ?? 0}` : '',
              `🤖 Bot Telegram : ${this.mode}${this.botUsername ? ` (@${this.botUsername})` : ''}`,
            ]
              .filter(Boolean)
              .join('\n')
          );
        } else {
          const q = this.deps.getQuotaSummary({ role: 'adjoint', user: actor.ybUser, chatId });
          await this.sendMessage(
            chatId,
            [
              `⚙️ Moteur : ${runner.running ? 'Actif' : 'Prêt'}`,
              `🛰️ SSH Host : ${curHost}`,
              `📦 Vos comptes SSH : ${scopedAcc.length}`,
              ...supLines,
              '',
              this.formatQuotaBlock(q, 'adjoint'),
            ]
              .filter(Boolean)
              .join('\n')
          );
        }
        return;
      }

      if (cmd === '/users' || cmd === '/online') {
        if (actor.tier === 'public') {
          await this.sendMessage(chatId, '⛔ Commande réservée à l’administrateur et aux assistants/revendeurs autorisés.');
          return;
        }
        const sup = this.deps.getSupervisionOverview?.(actor.ybUser || null, actor.tier, chatId);
        if (!sup) {
          await this.sendMessage(chatId, '⚠️ Module de supervision indisponible.');
          return;
        }
        const onlyOnline = cmd === '/online' || (parts[1] || '').toLowerCase() === 'connected';
        const filterArg = (parts[1] || '').toLowerCase();
        let list = sup.accounts;
        if (onlyOnline) list = list.filter((a) => a.status === 'CONNECTÉ');
        else if (filterArg === 'disconnected') list = list.filter((a) => a.status === 'DÉCONNECTÉ');
        else if (filterArg === 'unknown') list = list.filter((a) => a.status === 'ÉTAT INCONNU');
        else if (filterArg === 'blocked') list = list.filter((a) => a.blocked);

        if (!list.length) {
          await this.sendMessage(
            chatId,
            onlyOnline
              ? '🔴 Aucun compte SSH actuellement connecté.'
              : 'Aucun compte SSH trouvé dans votre périmètre.'
          );
          return;
        }
        const header = onlyOnline
          ? `🟢 Utilisateurs CONNECTÉS (${list.length}) :`
          : `👥 Comptes SSH (${list.length} · 🟢 ${sup.stats.connectedCount} | 🔴 ${sup.stats.disconnectedCount} | 🟡 ${sup.stats.unknownCount}) :`;
        const lines = [
          header,
          ...list.slice(0, 25).map((a) => {
            const badge = a.blocked
              ? '⛔ BLOQUÉ'
              : a.status === 'CONNECTÉ'
                ? '🟢 CONNECTÉ'
                : a.status === 'ÉTAT INCONNU'
                  ? '🟡 INCONNU'
                  : '🔴 DÉCONNECTÉ';
            const dur = a.connectionDurationSec > 0 ? ` · ${formatDurationCompact(a.connectionDurationSec)}` : '';
            const sess = a.activeSessionsCount > 0 ? ` · ${a.activeSessionsCount} sess.` : '';
            const spd = a.status === 'CONNECTÉ' && (a.downloadMbps > 0 || a.uploadMbps > 0)
              ? ` · ⚡ ↓${a.downloadMbps || 0}/↑${a.uploadMbps || 0} Mbps`
              : '';
            const ip = a.remoteIp ? ` · IP ${a.remoteIp}` : '';
            const quota = a.bandwidthLimitBytes > 0 ? `/${formatFrenchBytes(a.bandwidthLimitBytes)}` : '';
            return `• ${a.sshUsername} — ${badge}${sess}${dur}${spd} · ${a.serverAddress || '—'} · 📊 ${formatFrenchBytes(a.totalBytes)}${quota}${ip}`;
          }),
          list.length > 25 ? `\n(${list.length - 25} autre(s) — utilisez /check <utilisateur> ou /conso <utilisateur>)` : '',
        ].filter(Boolean);
        await this.sendMessage(chatId, lines.join('\n'));
        return;
      }

      if (cmd === '/check') {
        const queryUser = (parts[1] || '').trim().toLowerCase();
        if (!queryUser) {
          await this.sendMessage(chatId, 'Usage : /check <NOM_UTILISATEUR>');
          return;
        }
        const sup = this.deps.getSupervisionOverview?.(actor.ybUser || null, actor.tier, chatId);
        if (!sup) {
          await this.sendMessage(chatId, '⚠️ Module de supervision indisponible.');
          return;
        }
        const match =
          sup.accounts.find((a) => a.sshUsername.toLowerCase() === queryUser) ||
          sup.accounts.find((a) => a.sshUsername.toLowerCase() === `danaelssh-${queryUser}`) ||
          sup.accounts.find((a) => a.sshUsername.toLowerCase().includes(queryUser));
        if (!match) {
          await this.sendMessage(chatId, `⛔ Compte « ${parts[1]} » introuvable ou hors de votre périmètre.`);
          return;
        }
        const detail = this.deps.getUsageDetail?.(actor.ybUser || null, match.sshUsername, actor.tier, chatId);
        const uAcc = detail?.account;
        const statusEmoji = match.status === 'CONNECTÉ' ? '🟢' : match.status === 'ÉTAT INCONNU' ? '🟡' : '🔴';
        const lines = [
          `🔍 État du compte : ${match.sshUsername}`,
          `• Statut : ${statusEmoji} ${match.status}${match.blocked ? ` (⛔ BLOQUÉ : ${match.blockedReason || 'manuel'})` : ''}`,
          match.status === 'CONNECTÉ' && (match.downloadMbps || match.uploadMbps)
            ? `• Débit actuel : ↓ ${match.downloadMbps || 0} Mbps · ↑ ${match.uploadMbps || 0} Mbps${match.pingMs != null ? ` (${match.pingMs} ms)` : ''}`
            : '',
          `• Serveur associé : ${match.serverAddress || '—'} (${match.serverId || '—'})`,
          `• Sessions actives : ${match.activeSessionsCount}`,
          match.connectionDurationSec > 0 ? `• Durée connexion : ${formatDurationCompact(match.connectionDurationSec)}` : '',
          match.remoteIp ? `• IP distante : ${match.remoteIp}` : '',
          match.lastConnectedAt ? `• Dernière connexion : ${new Date(match.lastConnectedAt * 1000).toLocaleString('fr-FR')}` : '• Dernière connexion : jamais observée',
          match.lastActivityAt ? `• Dernière activité : ${new Date(match.lastActivityAt * 1000).toLocaleString('fr-FR')}` : '',
          `• Consommation totale : ${formatFrenchBytes(match.totalBytes)} (↓ ${formatFrenchBytes(match.rxBytes)} · ↑ ${formatFrenchBytes(match.txBytes)})`,
          uAcc ? `• Aujourd’hui : ${formatFrenchBytes(uAcc.todayBytes)} · Ce mois : ${formatFrenchBytes(uAcc.monthBytes)}` : '',
          match.bandwidthLimitBytes > 0
            ? `• Plafond quota : ${buildUsageProgressBar(uAcc?.quotaPct ?? match.usagePct)} (${formatFrenchBytes(uAcc?.periodBytes ?? match.totalBytes)} / ${formatFrenchBytes(match.bandwidthLimitBytes)})`
            : '• Plafond quota : Illimité',
        ].filter(Boolean);
        await this.sendMessage(chatId, lines.join('\n'), {
          inline_keyboard: [[{ text: '📈 Détails & 7 jours (/conso)', callback_data: `conso_ref:${match.sshUsername.slice(0, 48)}` }]],
        });
        return;
      }

      if (cmd === '/conso' || cmd === '/usage') {
        const target = (parts[1] || '').trim();
        if (!target) {
          const view = this.buildUsageListView(chatId, actor);
          await this.sendMessage(chatId, view.text, view.replyMarkup);
          return;
        }
        const detail = this.deps.getUsageDetail?.(actor.ybUser || null, target, actor.tier, chatId);
        if (!detail) {
          await this.sendMessage(chatId, `⛔ Compte « ${target} » introuvable ou hors de votre périmètre.`);
          return;
        }
        const view = this.buildUsageDetailView(detail, actor.tier, false);
        await this.sendMessage(chatId, view.text, view.replyMarkup);
        return;
      }

      if (cmd === '/top') {
        if (actor.tier === 'public') {
          await this.sendMessage(chatId, '⛔ Commande réservée à l’administrateur et aux assistants autorisés.');
          return;
        }
        const arg = (parts[1] || 'total').toLowerCase();
        const scope: 'day' | 'month' | 'total' =
          arg === 'jour' || arg === 'day' || arg === 'today'
            ? 'day'
            : arg === 'mois' || arg === 'month'
              ? 'month'
              : 'total';
        const scopeTitle = scope === 'day' ? 'Aujourd’hui' : scope === 'month' ? 'Ce mois' : 'Total cumulé';
        const top = this.deps.getTopUsage?.(actor.ybUser || null, scope, 10, actor.tier, chatId) || [];
        if (!top.length) {
          await this.sendMessage(chatId, 'Aucune consommation enregistrée pour le moment.');
          return;
        }
        const lines = [
          `🏆 Top 10 consommateurs (${scopeTitle}) :`,
          ...top.map((a: any, idx: number) => {
            const val = scope === 'day' ? a.todayBytes : scope === 'month' ? a.monthBytes : a.totalBytes;
            const icon = a.blocked ? '⛔' : a.status === 'CONNECTÉ' ? '🟢' : '🔴';
            const qTxt = a.quotaBytes > 0 ? ` · ${a.quotaPct ?? 0}%` : '';
            return `${idx + 1}. ${icon} ${a.user} — ${formatFrenchBytes(val)}${qTxt}`;
          }),
        ];
        await this.sendMessage(chatId, lines.join('\n'));
        return;
      }

      if (cmd === '/rapport' || cmd === '/report') {
        const arg = (parts[1] || '').toLowerCase();
        const currentSubs = this.deps.getDailyReportSubscribers?.() || [];
        const isSub = currentSubs.includes(chatId);
        if (!arg || !['on', 'off', '1', '0', 'oui', 'non'].includes(arg)) {
          const hour = Math.max(0, Math.min(23, Number(process.env.USAGE_REPORT_HOUR || 20) || 20));
          await this.sendMessage(
            chatId,
            `📅 Rapport journalier automatique : ${isSub ? '✅ ACTIVÉ' : '⏹️ DÉSACTIVÉ'} (heure d’envoi : ${String(hour).padStart(2, '0')}h00 ${this.deps.getUsageTimeZone?.() || 'UTC'}).\nUsage : /rapport on ou /rapport off`
          );
          return;
        }
        const enable = ['on', '1', 'oui'].includes(arg);
        this.deps.setDailyReportSubscription?.(chatId, enable);
        await this.sendMessage(
          chatId,
          enable
            ? '✅ Rapport journalier activé pour cette discussion.'
            : '⏹️ Rapport journalier désactivé pour cette discussion.'
        );
        return;
      }

      if (cmd === '/server') {
        if (actor.tier === 'public') {
          await this.sendMessage(chatId, '⛔ Commande réservée à l’administrateur et aux assistants/revendeurs autorisés.');
          return;
        }
        const sup = this.deps.getSupervisionOverview?.(actor.ybUser || null, actor.tier, chatId);
        if (!sup) {
          await this.sendMessage(chatId, '⚠️ Module de supervision indisponible.');
          return;
        }
        const srvs = sup.servers || [];
        const lines = [
          `🖥️ Serveurs supervisés (${srvs.length}) — Récepteur UDP :${sup.receiver?.udpPort || 41234} (${sup.receiver?.udpListening ? 'Actif' : 'HTTP/Mobile'})`,
          ...srvs.map((s) => {
            const stIcon = s.status === 'EN LIGNE' ? '🟢' : s.status === 'DÉGRADÉ' ? '🟡' : '🔴';
            const lastStr = s.lastSeenAt ? ` · vu ${formatDurationCompact(Math.max(0, Math.floor(Date.now() / 1000 - s.lastSeenAt)))}` : '';
            return `• ${s.name} (${s.host}) — ${stIcon} ${s.status} · ${s.onlineUsersCount} user(s) · ${s.activeSessionsCount} sess. · pkts ${s.packetsReceived} ok / ${s.packetsRejected} rej.${lastStr}`;
          }),
        ];
        await this.sendMessage(chatId, lines.join('\n'));
        return;
      }

      if (cmd === '/sessions') {
        if (actor.tier === 'public') {
          await this.sendMessage(chatId, '⛔ Commande réservée à l’administrateur et aux assistants/revendeurs autorisés.');
          return;
        }
        const sup = this.deps.getSupervisionOverview?.(actor.ybUser || null, actor.tier, chatId);
        if (!sup) {
          await this.sendMessage(chatId, '⚠️ Module de supervision indisponible.');
          return;
        }
        const sess = sup.sessions || [];
        if (!sess.length) {
          await this.sendMessage(chatId, 'Aucune session active en ce moment dans votre périmètre.');
          return;
        }
        const now = Math.floor(Date.now() / 1000);
        const lines = [
          `🔗 Sessions actives (${sess.length}) :`,
          ...sess.slice(0, 25).map((s: any) => {
            const dur = formatDurationCompact(Math.max(0, now - Number(s.startedAt || now)));
            const stateTag = s.uncertain ? '🟡 INCERTAIN' : '🟢 ACTIF';
            const ip = s.remoteIp ? ` · IP ${s.remoteIp}` : '';
            return `• ${s.sshUsername} [${s.sessionId}] — ${stateTag} · ${s.serverHost || s.serverId} · ${dur} · ${formatFrenchBytes((s.rxBytes || 0) + (s.txBytes || 0))}${ip}`;
          }),
        ];
        await this.sendMessage(chatId, lines.join('\n'));
        return;
      }

      if (cmd === '/block' || cmd === '/unblock' || cmd === '/limit') {
        if (actor.tier === 'public') {
          await this.sendMessage(chatId, '⛔ Commande réservée à l’administrateur et aux assistants autorisés.');
          return;
        }
        const targetUser = (parts[1] || '').trim();
        if (!targetUser) {
          await this.sendMessage(
            chatId,
            cmd === '/limit'
              ? 'Usage : /limit <NOM_UTILISATEUR> <Mo|0>'
              : `Usage : ${cmd} <NOM_UTILISATEUR>${cmd === '/block' ? ' [raison]' : ''}`
          );
          return;
        }
        const actorInfo = {
          user: actor.ybUser || null,
          role: actor.tier,
          chatId,
          name: actor.ybUser?.username || `tg_${chatId}`,
        };
        if (cmd === '/block') {
          const reason = parts.slice(2).join(' ').trim() || `Bloqué via Telegram (${actorInfo.name})`;
          const r = this.deps.blockSshAccount?.(targetUser, reason, actorInfo);
          await this.sendMessage(chatId, r?.ok ? `⛔ Compte ${targetUser} bloqué (${reason}).` : `❌ ${r?.error || 'Impossible de bloquer ce compte.'}`);
          return;
        }
        if (cmd === '/unblock') {
          const r = this.deps.unblockSshAccount?.(targetUser, actorInfo);
          await this.sendMessage(chatId, r?.ok ? `✅ Compte ${targetUser} débloqué.` : `❌ ${r?.error || 'Impossible de débloquer ce compte.'}`);
          return;
        }
        const limitMb = Number(parts[2]);
        if (parts[2] === undefined || !Number.isFinite(limitMb) || limitMb < 0) {
          await this.sendMessage(chatId, 'Usage : /limit <NOM_UTILISATEUR> <Mo|0> (0 = illimité)');
          return;
        }
        const r = this.deps.setSshBandwidthLimit?.(targetUser, limitMb, actorInfo);
        await this.sendMessage(
          chatId,
          r?.ok
            ? `📊 Plafond conso pour ${targetUser} : ${limitMb > 0 ? `${limitMb} Mo` : 'Illimité'}.`
            : `❌ ${r?.error || 'Impossible de définir la limite.'}`
        );
        return;
      }

      if (cmd === '/zivpn' || cmd === '/ziv') {
        await this.executeCreateZivpnCommand(chatId, actor, parts.slice(1), msg.from?.username);
        return;
      }

      if (cmd === '/udp' || cmd === '/newudp') {
        await this.executeCreateUdpCommand(chatId, actor, parts.slice(1), msg.from?.username);
        return;
      }

      if (cmd === '/udplist') {
        const list = (this.deps.listUdpConfigs?.(actor.ybUser || null, actor.tier) || []).slice(0, 15);
        if (!list.length) {
          await this.sendMessage(chatId, 'Aucun compte UDP/ZIVPN enregistré dans votre espace. Envoyez /udp ou /zivpn pour en générer un.');
          return;
        }
        const lines = [
          `📡 Comptes UDP Custom & ZIVPN (${list.length}) :`,
          ...list.map((h) => {
            const tag = h.protocolMode === 'zivpn' ? '[ZIVPN]' : '[UDP]';
            const exp = h.expiresDate ? ` · exp ${h.expiresDate}` : '';
            return `• ${tag} ${h.username || 'yb-udp'} | MdP: ${h.password || h.authPassword} | ${h.serverHost}:${h.port} (${h.startPort ?? 6000}-${h.endPort ?? 19999})${exp}`;
          }),
          '',
          'Créer UDP Request : /udp [user] [pass] [port|start-end] [host] [jours|YYYY-MM-DD]',
          'Créer ZIVPN : /zivpn [motdepasse] [jours|YYYY-MM-DD] [host] [port] [start-end]',
        ];
        await this.sendMessage(chatId, lines.join('\n'));
        return;
      }

      if (cmd === '/hysteria' || cmd === '/histeria') {
        if (!this.deps.generateHysteria) {
          await this.sendMessage(chatId, '⚠️ Générateur UDP Hysteria non disponible.');
          return;
        }
        const srv = this.resolveAppUdpTarget();
        const rawHost = parts[1] && !/^\d+$/.test(parts[1]) && !['v1', 'v2'].includes(parts[1].toLowerCase())
          ? parts[1]
          : srv.host;
        const portArg = parts.find((p: string, idx: number) => idx > 0 && /^\d+$/.test(p));
        const verArg = parts.find((p: string, idx: number) => idx > 0 && ['v1', 'v2'].includes(p.toLowerCase()));
        try {
          const rec = this.deps.generateHysteria({
            serverHost: rawHost,
            port: portArg ? Number(portArg) : undefined,
            version: (verArg?.toLowerCase() as 'v1' | 'v2') || 'v2',
            owner: {
              id: actor.ybUser?.id ?? actor.pubUser?.webUserId ?? null,
              username: actor.ybUser?.username || (msg.from?.username ? `@${msg.from.username}` : `tg_${chatId}`),
              role: actor.tier,
            },
          });
          await this.sendMessage(
            chatId,
            [
              `⚡ Configuration UDP Hysteria ${rec.version.toUpperCase()} générée`,
              `• Hôte : ${rec.serverHost}:${rec.port} (port-hopping ${rec.portHopping})`,
              `• Utilisateur : ${rec.username} · Auth : ${rec.authPassword}`,
              rec.obfsPassword ? `• Obfs (${rec.obfsType}) : ${rec.obfsPassword}` : '• Obfs : aucun',
              `• Débit cible : ↑ ${rec.upMbps} Mbps / ↓ ${rec.downMbps} Mbps`,
              '',
              '🔗 URI d’import rapide :',
              rec.uri,
            ].join('\n')
          );
          const safe = rec.name.replace(/[^\w-]/g, '_') || `hysteria_${rec.id}`;
          await this.sendDocument(chatId, `${safe}.json`, rec.clientJson, `Client UDP Hysteria ${rec.version.toUpperCase()} (${rec.serverHost})`).catch(() => {});
        } catch (err: any) {
          await this.sendMessage(chatId, `❌ ${err?.message || 'Erreur génération Hysteria'}`);
        }
        return;
      }

      if (cmd === '/proxies') {
        if (actor.tier !== 'admin') {
          await this.sendMessage(chatId, "⛔ Commande réservée à l'administrateur principal.");
          return;
        }
        const proxies = this.deps.listProxies();
        const avail = proxies.filter((p) => !p.restricted && p.status === 'Disponible');
        const used = proxies.filter((p) => p.restricted || p.status?.includes('4j'));
        this.deps.runDiscoveryIfLow();
        const lines = [
          `🌐 Pool de proxys : ${avail.length} disponible(s), ${used.length} utilisé(s) (4j), ${proxies.length} total.`,
          ...avail.slice(0, 8).map((p) => `• ${p.label} — IP ${p.last_public_ip || '?'} (${p.latency_ms ?? '?'} ms)`),
        ];
        if (avail.length < 3) lines.push('\n🔄 Recherche automatique de nouveaux proxys vierges déclenchée.');
        await this.sendMessage(chatId, lines.join('\n'));
        return;
      }

      // --- Strictly Admin Commands ---
      const ADMIN_CMDS = new Set([
        '/admin',
        '/adjoints',
        '/add_adjoint',
        '/link_adjoint',
        '/set_adjoint_quota',
        '/suspend_adjoint',
        '/activate_adjoint',
        '/del_adjoint',
        '/public_toggle',
        '/public_quota',
        '/public_users',
        '/set_user_quota',
        '/suspend',
        '/unsuspend',
        '/purge',
        '/audit',
      ]);

      if (ADMIN_CMDS.has(cmd)) {
        if (actor.tier !== 'admin') {
          await this.sendMessage(
            chatId,
            `⛔ Commande réservée à l'administrateur principal. Votre niveau : ${actor.tier.toUpperCase()} (${chatId}).`
          );
          return;
        }
        const adminActor = {
          id: actor.ybUser?.id ?? null,
          username: actor.ybUser?.username || `tg_admin_${chatId}`,
          telegramChatId: chatId,
        };

        if (cmd === '/admin') {
          await this.sendAdminPanel(chatId);
          return;
        }

        if (cmd === '/adjoints') {
          await this.sendAdjointsList(chatId);
          return;
        }

        if (cmd === '/add_adjoint') {
          const user = parts[1] || '';
          const pass = parts[2] || '';
          if (!user) {
            await this.startAdjointWizard(chatId);
            return;
          }
          if (!pass) {
            await this.startAdjointWizard(chatId, user);
            return;
          }
          const created = this.deps.createAdjoint(
            user,
            pass,
            {
              maxDailyCreations: parts[3] ? Number(parts[3]) : undefined,
              maxActiveConfigs: parts[4] ? Number(parts[4]) : undefined,
              telegramChatId: parts[5] || undefined,
            },
            adminActor
          );
          await this.sendMessage(
            chatId,
            `✅ Adjoint créé : ${created.username} (#${created.id})\n• Quota/jour : ${created.maxDailyCreations} · Max actifs : ${created.maxActiveConfigs}`,
            {
              inline_keyboard: [
                [
                  { text: '➕ Créer un autre adjoint', callback_data: 'admin:add_adjoint' },
                  { text: '👥 Liste des adjoints', callback_data: 'admin:adjoints' },
                ],
              ],
            }
          );
          return;
        }

        if (cmd === '/link_adjoint') {
          const ident = parts[1] || '';
          const tgId = parts[2] || '';
          if (!ident || !tgId) {
            await this.sendMessage(chatId, 'Usage : /link_adjoint <username|id> <telegramChatId|none>');
            return;
          }
          const updated = this.deps.updateAdjoint(ident, { telegramChatId: tgId }, adminActor);
          await this.sendMessage(
            chatId,
            `✅ Adjoint ${updated.username} mis à jour · Telegram Chat ID : ${updated.telegramChatId || 'aucun'}`
          );
          return;
        }

        if (cmd === '/set_adjoint_quota') {
          const ident = parts[1] || '';
          const daily = parts[2];
          if (!ident || !daily || !/^\d+$/.test(daily)) {
            await this.sendMessage(chatId, 'Usage : /set_adjoint_quota <username|id> <quotaJour> [maxActifs]');
            return;
          }
          const updated = this.deps.updateAdjoint(
            ident,
            {
              maxDailyCreations: Number(daily),
              maxActiveConfigs: parts[3] && /^\d+$/.test(parts[3]) ? Number(parts[3]) : undefined,
            },
            adminActor
          );
          await this.sendMessage(
            chatId,
            `✅ Quotas adjoint ${updated.username} : ${updated.maxDailyCreations}/jour · max ${updated.maxActiveConfigs} actifs`
          );
          return;
        }

        if (cmd === '/suspend_adjoint' || cmd === '/activate_adjoint') {
          const ident = parts[1] || '';
          if (!ident) {
            await this.sendMessage(chatId, `Usage : ${cmd} <username|id>`);
            return;
          }
          const active = cmd === '/activate_adjoint';
          const updated = this.deps.updateAdjoint(ident, { active }, adminActor);
          await this.sendMessage(
            chatId,
            `${active ? '✅ Adjoint réactivé' : '⛔ Adjoint suspendu'} : ${updated.username}`
          );
          return;
        }

        if (cmd === '/del_adjoint') {
          const ident = parts[1] || '';
          if (!ident) {
            await this.sendMessage(chatId, 'Usage : /del_adjoint <username|id>');
            return;
          }
          const removed = this.deps.deleteAdjoint(ident, adminActor);
          await this.sendMessage(chatId, `🗑️ Adjoint supprimé : ${removed.username} (#${removed.id})`);
          return;
        }

        if (cmd === '/public_toggle') {
          const arg = (parts[1] || '').toLowerCase();
          if (!['on', 'off', 'true', 'false', '1', '0'].includes(arg)) {
            const cur = this.deps.getPublicSettings().publicBotEnabled;
            await this.sendMessage(
              chatId,
              `Mode Semi-Public actuellement : ${cur ? 'ON' : 'OFF'}\nUsage : /public_toggle <on|off>`
            );
            return;
          }
          const enabled = ['on', 'true', '1'].includes(arg);
          const s = this.deps.updatePublicSettings({ publicBotEnabled: enabled }, adminActor);
          await this.sendMessage(
            chatId,
            `✅ Accès bot semi-public : ${s.publicBotEnabled ? 'ACTIVÉ' : 'DÉSACTIVÉ'}`
          );
          return;
        }

        if (cmd === '/public_quota') {
          if (!parts[1] || !/^\d+$/.test(parts[1])) {
            const s = this.deps.getPublicSettings();
            await this.sendMessage(
              chatId,
              [
                '⚙️ Limites publiques actuelles :',
                `• Quota journalier : ${s.dailyLimit}/jour`,
                `• Max actifs : ${s.maxActiveAccounts}`,
                `• Cooldown : ${s.cooldownSeconds}s`,
                `• Anti-spam : ${s.spamMaxMsgsPer15s} msgs / 15s`,
                '',
                'Usage : /public_quota <quotaJour> [maxActifs] [cooldownSec] [spamMax15s]',
              ].join('\n')
            );
            return;
          }
          const patch: Partial<PublicSettings> = { dailyLimit: Number(parts[1]) };
          if (parts[2] && /^\d+$/.test(parts[2])) patch.maxActiveAccounts = Number(parts[2]);
          if (parts[3] && /^\d+$/.test(parts[3])) patch.cooldownSeconds = Number(parts[3]);
          if (parts[4] && /^\d+$/.test(parts[4])) patch.spamMaxMsgsPer15s = Number(parts[4]);
          const s = this.deps.updatePublicSettings(patch, adminActor);
          await this.sendMessage(
            chatId,
            `✅ Limites publiques mises à jour : ${s.dailyLimit}/jour · max ${s.maxActiveAccounts} actifs · cooldown ${s.cooldownSeconds}s · anti-spam ${s.spamMaxMsgsPer15s}/15s`
          );
          return;
        }

        if (cmd === '/public_users') {
          const users = this.deps.listPublicUsers().slice(0, 25);
          if (!users.length) {
            await this.sendMessage(chatId, 'Aucun utilisateur public enregistré pour le moment.');
            return;
          }
          const lines = [
            `🌐 Utilisateurs publics (${users.length} affichés) :`,
            ...users.map(
              (u) =>
                `• ${u.chatId}${u.username ? ` (@${u.username})` : ''} — ${u.suspended ? '⛔ Suspendu' : '✅ Actif'} · ${u.creationsToday}/${u.effectiveDailyQuota}/j · Total ${u.totalCreations}`
            ),
          ];
          await this.sendMessage(chatId, lines.join('\n'));
          return;
        }

        if (cmd === '/set_user_quota') {
          const targetId = parts[1] || '';
          const dailyRaw = parts[2] || '';
          if (!targetId || !dailyRaw) {
            await this.sendMessage(chatId, 'Usage : /set_user_quota <chatId> <quotaJour|default> [maxActifs|default]');
            return;
          }
          const customDaily = dailyRaw === 'default' ? null : Number(dailyRaw);
          const customMax =
            parts[3] !== undefined ? (parts[3] === 'default' ? null : Number(parts[3])) : undefined;
          const updated = this.deps.updatePublicUser(
            targetId,
            {
              customDailyQuota: customDaily !== null && Number.isNaN(customDaily) ? null : customDaily,
              customMaxAccounts:
                customMax !== undefined ? (customMax !== null && Number.isNaN(customMax) ? null : customMax) : undefined,
            },
            adminActor
          );
          await this.sendMessage(
            chatId,
            `✅ Quota utilisateur ${updated.chatId} mis à jour : jour=${updated.customDailyQuota ?? 'défaut'}, max=${updated.customMaxAccounts ?? 'défaut'}`
          );
          return;
        }

        if (cmd === '/suspend' || cmd === '/unsuspend') {
          const targetId = parts[1] || '';
          if (!targetId) {
            await this.sendMessage(chatId, `Usage : ${cmd} <chatId>`);
            return;
          }
          const suspended = cmd === '/suspend';
          const updated = this.deps.updatePublicUser(targetId, { suspended }, adminActor);
          await this.sendMessage(
            chatId,
            `${suspended ? '⛔ Utilisateur suspendu' : '✅ Utilisateur réactivé'} : ${updated.chatId}`
          );
          return;
        }

        if (cmd === '/audit') {
          const logs = this.deps.listAuditLogs(15);
          if (!logs.length) {
            await this.sendMessage(chatId, 'Aucune action administrative enregistrée.');
            return;
          }
          const lines = [
            '📜 Dernières opérations administratives :',
            ...logs.map(
              (l) =>
                `• ${new Date(l.ts).toLocaleString('fr-FR')} [${l.actorName}] ${l.action} → ${l.target} (${l.detail})`
            ),
          ];
          await this.sendMessage(chatId, lines.join('\n'));
          return;
        }

        if (cmd === '/purge') {
          const res = this.deps.purgeAllExpired(adminActor.username);
          const total = res.profiles.length + res.accounts.length;
          await this.sendMessage(
            chatId,
            total
              ? `🧹 Purge terminée : ${res.accounts.length} compte(s) SSH et ${res.profiles.length} configuration(s) expirés (> ${RETENTION_DAYS} jours) supprimés.`
              : `✅ Aucun élément expiré (> ${RETENTION_DAYS} jours) à purger.`
          );
          return;
        }
      }

      if (actor.tier === 'admin' && this.adminWizard.has(chatId) && !text.startsWith('/')) {
        await this.handleAdjointWizardStep(chatId, actor, text);
        return;
      }

      await this.sendMessage(chatId, 'Commande non reconnue. Envoyez /help pour voir les commandes.');
    } catch (err: any) {
      this.lastError = err?.message || String(err);
      this.deps.emitLog('ERROR', `[Telegram] Erreur traitement message : ${this.lastError}`);
      try {
        await this.sendMessage(chatId, `❌ Erreur : ${this.lastError}`);
      } catch {
        // ignore
      }
    }
  }

  private async probePublicWebhookTarget(baseUrl: string): Promise<boolean> {
    if (!baseUrl || !baseUrl.startsWith('https://')) return false;
    try {
      const resp = await fetch(`${baseUrl}/api/ping`, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
      });
      if (resp.status !== 200) return false;
      const data: any = await resp.json().catch(() => null);
      return Boolean(data && data.ok === true);
    } catch {
      return false;
    }
  }

  private async registerWebhookForBaseUrl(baseUrl: string): Promise<string> {
    const cleanBase = baseUrl.trim().replace(/\/+$/, '');
    const targetWebhook = `${cleanBase}/api/telegram/webhook`;
    const payload: Record<string, any> = {
      url: targetWebhook,
      allowed_updates: ['message', 'edited_message', 'callback_query'],
    };
    if (this.webhookSecret) payload.secret_token = this.webhookSecret;
    await this.callApi('setWebhook', payload);
    this.webhookUrl = targetWebhook;
    this.mode = 'webhook';
    this.lastError = '';
    this.lastWebhookCheckAt = Date.now();
    this.pollingActive = false;
    this.pollGeneration += 1;
    return targetWebhook;
  }

  async maybePromotePublicWebhook(candidateBaseUrl: string): Promise<void> {
    if (!this.token || this.stopped || this.manualModeOverride === 'polling') return;
    const clean = String(candidateBaseUrl || '').trim().replace(/\/+$/, '');
    if (!clean.startsWith('https://')) return;
    const expectedWebhook = `${clean}/api/telegram/webhook`;
    if (this.mode === 'webhook' && this.webhookUrl === expectedWebhook) {
      this.observedPublicBaseUrl = clean;
      return;
    }
    const now = Date.now();
    const lastUrlCheck = this.lastPromoteCheckByUrl.get(clean) || 0;
    if (this.promoteInFlight || now - lastUrlCheck < 120_000) return;
    this.lastPromoteCheckByUrl.set(clean, now);
    this.promoteInFlight = true;
    try {
      const reachable = await this.probePublicWebhookTarget(clean);
      if (!reachable) return;
      this.observedPublicBaseUrl = clean;
      if (this.webhookUrl && this.webhookUrl !== expectedWebhook) {
        const existingBase = this.webhookUrl.replace(/\/api\/telegram\/webhook$/, '');
        const existingOk = await this.probePublicWebhookTarget(existingBase);
        if (existingOk && this.mode === 'webhook') return;
      }
      const target = await this.registerWebhookForBaseUrl(clean);
      this.deps.emitLog('INFO', `[Telegram] URL publique détectée (${clean}) — Webhook réveil-auto activé : ${target}`);
    } catch {
      // ignore auto-promote errors
    } finally {
      this.promoteInFlight = false;
    }
  }

  private startWatchdog(): void {
    if (this.watchdogTimer || !this.token) return;
    this.watchdogTimer = setInterval(() => {
      if (this.stopped || !this.token) return;

      if (this.mode === 'disabled') {
        void this.start();
        return;
      }

      if (this.mode === 'polling') {
        const nowSec = Date.now() / 1000;
        const stale = this.lastPollAt != null && nowSec - this.lastPollAt > 42;
        if (!this.pollingActive || stale) {
          this.deps.emitLog(
            'WARNING',
            stale
              ? '[Telegram] Relance automatique du polling (connexion inactive détectée par le watchdog).'
              : '[Telegram] Watchdog : redémarrage du polling Telegram...'
          );
          this.startPollingLoop(true);
        }
        return;
      }

      if (this.mode === 'webhook' && Date.now() - this.lastWebhookCheckAt > 300_000) {
        this.lastWebhookCheckAt = Date.now();
        void (async () => {
          try {
            const info = await this.callApi('getWebhookInfo');
            const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
            if ((!info?.url || info.url !== this.webhookUrl) && appUrl.startsWith('https://')) {
              const canRegisterSelf = await this.probePublicWebhookTarget(appUrl);
              if (canRegisterSelf) {
                const target = await this.registerWebhookForBaseUrl(appUrl);
                this.deps.emitLog('INFO', `[Telegram] Watchdog : Webhook ré-enregistré sur ${target}`);
              } else if (info?.url) {
                this.webhookUrl = String(info.url);
              }
            } else if (info?.last_error_message) {
              this.lastError = String(info.last_error_message);
            }
          } catch (err: any) {
            this.lastError = err?.message || String(err);
          }
        })();
      }
    }, 30_000);
    this.watchdogTimer.unref();
  }

  async start(): Promise<void> {
    if (!this.token) {
      this.mode = 'disabled';
      return;
    }
    this.stopped = false;
    try {
      const me = await this.callApi('getMe');
      this.botUsername = String(me?.username || '');
      this.deps.emitLog('INFO', `[Telegram] Bot connecté (mode semi-public) : @${this.botUsername}`);

      await this.callApi('setMyCommands', {
        commands: [
          { command: 'start', description: 'Menu principal & statut' },
          { command: 'create', description: 'Créer un compte SSH (.npvs / .dark)' },
          { command: 'loop', description: 'Boucle création multi-comptes (staff)' },
          { command: 'host', description: 'Choisir SSH Host (m.batch.com, pagnol, peddygist)' },
          { command: 'udp', description: 'Créer un compte UDP Custom (SocksTunnel)' },
          { command: 'hysteria', description: 'Générer une config UDP Hysteria' },
          { command: 'accounts', description: 'Voir vos comptes générés' },
          { command: 'npvs', description: 'Exporter un compte en .npvs' },
          { command: 'dark', description: 'Exporter un compte en .dark' },
          { command: 'code', description: 'Code Online & Hors-Ligne App VPN' },
          { command: 'status', description: 'État serveur & supervision UDP' },
          { command: 'users', description: 'Statut des comptes SSH' },
          { command: 'online', description: 'Comptes actuellement connectés' },
          { command: 'check', description: 'Vérifier un compte SSH' },
          { command: 'conso', description: 'Consommation de données par compte' },
          { command: 'top', description: 'Top consommateurs de données' },
          { command: 'rapport', description: 'Activer/couper le rapport journalier' },
          { command: 'server', description: 'État des serveurs supervisés' },
          { command: 'sessions', description: 'Sessions actives en cours' },
          { command: 'quota', description: 'Voir vos quotas et limites' },
          { command: 'web', description: 'Obtenir un accès Web personnel' },
          { command: 'myid', description: 'Afficher votre Chat ID & rôle' },
          { command: 'admin', description: 'Panneau Admin & gestion adjoints' },
        ],
      }).catch(() => {});

      if (!this.reportTimer) {
        this.reportTimer = setInterval(() => {
          void this.checkAndSendDailyReport();
        }, 60_000);
        this.reportTimer.unref();
      }

      const whInfo = await this.callApi('getWebhookInfo').catch(() => null);
      if (whInfo && whInfo.url) {
        this.webhookUrl = String(whInfo.url);
      }
    } catch (err: any) {
      this.lastError = err?.message || String(err);
      this.deps.emitLog('WARNING', `[Telegram] Impossible de contacter l'API Telegram : ${this.lastError}`);
    }

    const prefMode = this.manualModeOverride || (process.env.TELEGRAM_MODE || 'auto').toLowerCase();
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');

    if (prefMode === 'webhook') {
      if (appUrl.startsWith('https://')) {
        try {
          const target = await this.registerWebhookForBaseUrl(appUrl);
          this.deps.emitLog('INFO', `[Telegram] Webhook actif : ${target}`);
          this.startWatchdog();
          return;
        } catch (err: any) {
          this.lastError = err?.message || String(err);
        }
      } else if (this.webhookUrl) {
        this.mode = 'webhook';
        this.lastError = '';
        this.lastWebhookCheckAt = Date.now();
        this.startWatchdog();
        return;
      }
    }

    if (prefMode === 'auto' && appUrl.startsWith('https://')) {
      const isPublic = await this.probePublicWebhookTarget(appUrl);
      if (isPublic) {
        try {
          const target = await this.registerWebhookForBaseUrl(appUrl);
          this.deps.emitLog('INFO', `[Telegram] Ingress public détecté — Webhook 24/7 activé : ${target}`);
          this.startWatchdog();
          return;
        } catch (err: any) {
          this.lastError = err?.message || String(err);
        }
      } else if (this.webhookUrl) {
        const existingBase = this.webhookUrl.replace(/\/api\/telegram\/webhook$/, '');
        const existingReachable = await this.probePublicWebhookTarget(existingBase);
        if (existingReachable) {
          // Another live public deployment owns the webhook — do NOT delete or hijack it from an auth-gated preview!
          this.mode = 'webhook';
          this.lastError = '';
          this.lastWebhookCheckAt = Date.now();
          this.deps.emitLog('INFO', `[Telegram] Webhook public actif conservé : ${this.webhookUrl}`);
          this.startWatchdog();
          return;
        }
        // Clear genuinely unreachable/dead webhook so polling can run cleanly
        await this.callApi('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
        this.webhookUrl = '';
      }
    }

    if (prefMode === 'polling' && this.webhookUrl) {
      await this.callApi('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
      this.webhookUrl = '';
    }

    this.startPollingLoop(true);
    this.startWatchdog();
  }

  private startPollingLoop(force = false): void {
    if (!this.token || this.stopped) return;
    if (this.pollingActive && !force) return;
    this.pollGeneration += 1;
    const myGen = this.pollGeneration;
    this.pollingActive = true;
    this.mode = 'polling';
    this.lastPollAt = Date.now() / 1000;

    void (async () => {
      let backoffMs = 1500;
      while (!this.stopped && this.mode === 'polling' && myGen === this.pollGeneration) {
        try {
          this.lastPollAt = Date.now() / 1000;
          const updates = await this.callApi(
            'getUpdates',
            {
              offset: this.updateOffset,
              timeout: 20,
              allowed_updates: ['message', 'edited_message', 'callback_query'],
            },
            28_000
          );
          if (myGen !== this.pollGeneration || this.stopped) break;
          this.lastPollAt = Date.now() / 1000;
          backoffMs = 1500;
          this.lastError = '';
          if (Array.isArray(updates)) {
            for (const u of updates) {
              if (typeof u.update_id === 'number' && u.update_id >= this.updateOffset) {
                this.updateOffset = u.update_id + 1;
              }
              void this.handleUpdate(u);
            }
          }
        } catch (err: any) {
          if (myGen !== this.pollGeneration || this.stopped) break;
          const msg = err?.message || String(err);
          if (err?.statusCode === 409 || /webhook is set/i.test(msg)) {
            const prefMode = this.manualModeOverride || (process.env.TELEGRAM_MODE || 'auto').toLowerCase();
            if (prefMode === 'webhook') {
              this.mode = 'webhook';
              this.lastError = '';
              this.deps.emitLog('INFO', '[Telegram] Webhook actif détecté — bascule en mode Webhook.');
              break;
            }
            const whInfo = await this.callApi('getWebhookInfo').catch(() => null);
            const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
            const currentWh = String(whInfo?.url || '');
            const reachable = currentWh ? await this.probePublicWebhookTarget(currentWh.replace(/\/api\/telegram\/webhook$/, '')) : false;
            if (reachable) {
              this.webhookUrl = currentWh;
              this.mode = 'webhook';
              this.lastError = '';
              this.lastWebhookCheckAt = Date.now();
              this.deps.emitLog('INFO', `[Telegram] Webhook public actif : ${currentWh}`);
              break;
            }
            // Stale/unreachable webhook blocking getUpdates: remove it and continue polling
            await this.callApi('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
            this.webhookUrl = '';
            if (appUrl.startsWith('https://') && (await this.probePublicWebhookTarget(appUrl))) {
              await this.registerWebhookForBaseUrl(appUrl).catch(() => {});
              break;
            }
            continue;
          }
          this.lastError = msg;
          await new Promise((r) => setTimeout(r, backoffMs));
          backoffMs = Math.min(15000, backoffMs * 1.5);
        }
      }
      if (myGen === this.pollGeneration) {
        this.pollingActive = false;
      }
    })();
  }

  stop(): void {
    this.stopped = true;
    this.pollGeneration += 1;
    this.pollingActive = false;
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.reportTimer) {
      clearInterval(this.reportTimer);
      this.reportTimer = null;
    }
  }

  mountRoutes(
    app: Express,
    requireAuth?: (req: Request, res: Response, next: () => void) => void,
    requireAdmin?: (req: Request, res: Response, next: () => void) => void,
    requireStaff?: (req: Request, res: Response, next: () => void) => void
  ): void {
    const pass = (_req: Request, _res: Response, next: () => void) => next();
    const authMw = requireAuth || pass;
    const adminMw = requireAdmin || pass;
    const staffMw = requireStaff || pass;

    app.get('/api/telegram/status', authMw, staffMw, (_req: Request, res: Response) => {
      res.json(this.getStatus());
    });

    app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
      if (this.webhookSecret) {
        const incomingSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
        const a = Buffer.from(incomingSecret);
        const b = Buffer.from(this.webhookSecret);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          res.status(401).json({ error: 'Secret webhook invalide' });
          return;
        }
      }
      this.mode = 'webhook';
      const update = req.body;
      if (!update || typeof update !== 'object') {
        res.status(200).json({ ok: true });
        return;
      }
      const updateId = Number(update.update_id);
      if (Number.isInteger(updateId) && updateId > 0) {
        if (this.seenWebhookUpdateIds.has(updateId)) {
          res.status(200).json({ ok: true, duplicate: true });
          return;
        }
        this.seenWebhookUpdateIds.add(updateId);
        if (this.seenWebhookUpdateIds.size > 500) {
          const oldest = this.seenWebhookUpdateIds.values().next().value;
          if (oldest !== undefined) this.seenWebhookUpdateIds.delete(oldest);
        }
      }
      try {
        // Wait up to 50s before replying so Cloud Run keeps CPU allocated while /create sends files (still <60s Telegram timeout)
        await Promise.race([
          this.handleUpdate(update),
          new Promise<void>((resolve) => setTimeout(resolve, 50_000)),
        ]);
      } catch (err: any) {
        this.lastError = err?.message || String(err);
      }
      if (!res.headersSent) {
        res.status(200).json({ ok: true });
      }
    });

    app.post('/api/telegram/register-webhook', authMw, adminMw, async (req: Request, res: Response) => {
      if (!this.token) {
        res.status(400).json({ detail: 'Configurez TELEGRAM_BOT_TOKEN dans les secrets/variables serveur.' });
        return;
      }
      try {
        const enable = req.body?.enabled !== false;
        if (!enable) {
          this.manualModeOverride = 'polling';
          await this.callApi('deleteWebhook', { drop_pending_updates: false });
          this.webhookUrl = '';
          this.startPollingLoop(true);
          this.startWatchdog();
          res.json({ ok: true, status: this.getStatus() });
          return;
        }
        const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
        const fwdHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
        const fwdProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
        const reqUrl = fwdHost && !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(fwdHost) ? `${fwdProto}://${fwdHost}` : '';
        const baseUrl = this.observedPublicBaseUrl || (reqUrl.startsWith('https://') ? reqUrl : '') || envUrl;
        if (!baseUrl || !baseUrl.startsWith('https://')) {
          res.status(400).json({ detail: 'APP_URL HTTPS requis pour activer le Webhook Telegram.' });
          return;
        }
        this.manualModeOverride = 'webhook';
        const targetWebhook = await this.registerWebhookForBaseUrl(baseUrl);
        this.startWatchdog();
        this.deps.emitLog('INFO', `[Telegram] Webhook enregistré sur ${targetWebhook}`);
        res.json({ ok: true, status: this.getStatus() });
      } catch (err: any) {
        this.lastError = err?.message || String(err);
        res.status(500).json({ detail: this.lastError });
      }
    });
  }
}
