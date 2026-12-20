(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const SSH_HOST_PRESETS = ['m.batch.com', 'abessvpn.pagnol.xyz', 'www.peddygist.com'];
  const DEFAULT_YB_PAYLOAD =
    'GET / HTTP/1.1[crlf]FoxNews.com;www.epicgames.com;us.shop.battle.net;unity3d.com;www.icloud.com;www.bing.com;www.samsung.com;store.nintendo.com.br;www.garena.com;n41-06-05.opera-mini.net[crlf]Host: {front}[crlf][crlf]' +
    'X / HTTP/1.1[crlf]FoxNews.com;www.epicgames.com;us.shop.battle.net;unity3d.com;www.icloud.com;www.bing.com;www.samsung.com;store.nintendo.com.br;www.garena.com;n41-06-05.opera-mini.net[crlf]Host: [host][crlf][crlf]' +
    'GET /tieme HTTP/1.1[crlf]Host: {distribution}[crlf]Backend: {backend}[crlf]Upgrade: websocket[crlf]Connection: Upgrade[crlf]User-agent:[ua][crlf][crlf]';

  const VIEW_TITLES = {
    dashboard: 'Tableau de bord',
    create: 'Créer un Compte',
    accounts: 'Mes Comptes',
    configs: 'Mes Configs (.npvs / .dark)',
    tunnels: 'NPV Tunnel & DarkTunnel',
    proxies: 'Proxys & Sessions',
    supervision: 'SUPERVISION DES CONNEXIONS',
    usage: 'Consommation de données',
    adjoints: 'Adjoints',
    mobilebuild: 'Build APK / Mobile',
    telegram: 'Bot Telegram',
    logs: 'Journal & Activité',
  };

  const el = {
    authGate: $('#auth-gate'),
    appWorkspace: $('#app-workspace'),
    appSidebar: $('#app-sidebar'),
    sidebarBackdrop: $('#sidebar-backdrop'),
    btnMobileMenu: $('#btn-mobile-menu'),
    currentViewTitle: $('#current-view-title'),
    topbarEngineStatus: $('#topbar-engine-status'),
    sideStatusDot: $('#side-status-dot'),
    topbarAction: $('#topbar-action'),
    ybAccessSub: $('#yb-access-sub'),
    ybWho: $('#yb-who'),
    btnTopAction: $('#btn-top-action'),
    btnYbLogout: $('#btn-yb-logout'),
    btnYbLogoutSide: $('#btn-yb-logout-side'),
    ybSetupBox: $('#yb-setup-box'),
    ybSetupForm: $('#yb-setup-form'),
    ybLoginBox: $('#yb-login-box'),
    ybLoginForm: $('#yb-login-form'),
    navTunnels: $('#nav-tunnels'),
    navProxies: $('#nav-proxies'),
    navSupervision: $('#nav-supervision'),
    navUsage: $('#nav-usage'),
    navAdjoints: $('#nav-adjoints'),
    navMobileBuild: $('#nav-mobilebuild'),
    navTelegram: $('#nav-telegram'),
    navLogs: $('#nav-logs'),
    runnerState: $('#runner-state-text'),
    runnerStep: $('#runner-step-text'),
    envSummary: $('#env-summary'),
    storageMode: $('#storage-mode-text'),
    tgSidebarStatus: $('#telegram-sidebar-status'),
    btnFbAuthSide: $('#btn-fb-auth-side'),
    btnFbAuth: $('#btn-fb-auth'),
    btnFbSync: $('#btn-fb-sync'),
    btnFbRestore: $('#btn-fb-restore'),
    fbSyncCallout: $('#fb-sync-callout'),
    fbSyncTitle: $('#fb-sync-title'),
    fbSyncDetail: $('#fb-sync-detail'),
    dashPersistenceAlert: $('#dash-persistence-alert'),
    btnDashGoPg: $('#btn-dash-go-pg'),
    btnDashGoCloud: $('#btn-dash-go-cloud'),
    dashLiveCard: $('#dash-live-card'),
    dashLiveCount: $('#dash-live-count'),
    dashLiveDl: $('#dash-live-dl'),
    dashLiveUl: $('#dash-live-ul'),
    dashLiveTbody: $('#dash-live-tbody'),
    alertBanner: $('#alert-banner'),
    alertTitle: $('#alert-title'),
    alertBody: $('#alert-body'),
    alertClose: $('#alert-close'),
    toast: $('#toast'),

    // Dashboard
    heroWelcomeTitle: $('#hero-welcome-title'),
    kpiAdjoints: $('#kpi-adjoints'),
    kpiAdjointsLabel: $('#kpi-adjoints-label'),
    kpiAdjointsSub: $('#kpi-adjoints-sub'),
    kpiAccounts: $('#kpi-accounts'),
    kpiAccountsSub: $('#kpi-accounts-sub'),
    kpiConfigs: $('#kpi-configs'),
    kpiConfigsSub: $('#kpi-configs-sub'),
    kpiProxies: $('#kpi-proxies'),
    kpiProxiesLabel: $('#kpi-proxies-label'),
    kpiBestServer: $('#kpi-best-server'),
    kpiConnectedCard: $('#kpi-connected-card'),
    kpiConnected: $('#kpi-connected'),
    kpiConnectedSub: $('#kpi-connected-sub'),
    chartRangeSelect: $('#chart-range-select'),
    activityChartSvg: $('#activity-chart-svg'),
    recentActivityList: $('#recent-activity-list'),
    btnRecentSeeAll: $('#btn-recent-see-all'),
    btnQuickRole: $('#btn-quick-role'),
    quickRoleLabel: $('#quick-role-label'),
    btnQuickExport: $('#btn-quick-export'),
    quickExportLabel: $('#quick-export-label'),
    ybRoleTitle: $('#yb-role-title'),
    ybRoleDesc: $('#yb-role-desc'),
    roleSpaceHeadline: $('#role-space-headline'),
    btnRoleSpaceGo: $('#btn-role-space-go'),

    // Create & Servers
    btnAutoCreate: $('#btn-auto-create'),
    btnStop: $('#btn-stop'),
    btnStart: $('#btn-start'),
    createLoopBar: $('#create-loop-bar'),
    batchCountInput: $('#batch-count-input'),
    btnRunCreateLoop: $('#btn-run-create-loop'),
    btnTestServers: $('#btn-test-servers'),
    btnQuickProbe: $('#btn-quick-probe'),
    inputUsername: $('#input-username'),
    inputPassword: $('#input-password'),
    selectServer: $('#select-server'),
    selectSession: $('#select-session'),
    exportSshHostCreate: $('#export-sshhost-create'),
    exportSshHostAccounts: $('#export-sshhost-accounts'),
    createAdvancedAccordion: $('#create-advanced-accordion'),
    serversTbody: $('#servers-tbody'),
    latestAccountBox: $('#latest-account-box'),
    latestResultTitle: $('#latest-result-title'),
    latestResultMeta: $('#latest-result-meta'),
    latestResultKv: $('#latest-result-kv'),
    latestResultActions: $('#latest-result-actions'),
    latestResultRaw: $('#latest-result-raw'),
    btnCopyLatestAll: $('#btn-copy-latest-all'),

    // Accounts
    accountsEmpty: $('#accounts-empty'),
    accountsSummaryWrap: $('#accounts-summary-wrap'),
    accountsSummaryTbody: $('#accounts-summary-tbody'),
    accountsList: $('#accounts-list'),

    // YoungBoy Configs
    btnOpenMobileBuild: $('#btn-open-mobilebuild'),
    btnDownloadZip: $('#btn-download-zip'),
    btnSampleNpvs: $('#btn-sample-npvs'),
    btnSampleDark: $('#btn-sample-dark'),
    ybProfileForm: $('#yb-profile-form'),
    ybSshSource: $('#yb-ssh-source'),
    btnYbAutofillSsh: $('#btn-yb-autofill-ssh'),
    ybSourceId: $('#yb-p-source-id'),
    ybSshHostPreset: $('#yb-sshhost-preset'),
    ybHostInput: $('#yb-p-sshhost'),
    ybFrontInput: $('#yb-p-front'),
    ybPayloadInput: $('#yb-p-payload'),
    ybProfilesTbody: $('#yb-profiles-tbody'),
    vpnCodesPreview: $('#vpn-codes-preview'),
    vpnCodesTitle: $('#vpn-codes-title'),
    vpnOnlineCodeOut: $('#vpn-online-code-out'),
    vpnOfflineCodeOut: $('#vpn-offline-code-out'),
    btnCopyOnlineCode: $('#btn-copy-online-code'),
    btnCopyOfflineCode: $('#btn-copy-offline-code'),
    vpnImportForm: $('#vpn-import-form'),
    vpnImportInput: $('#vpn-import-input'),
    vpnImportFile: $('#vpn-import-file'),

    // UDP Hysteria / Serveur Custom UDP / ZIVPN & VPS Réel
    hysteriaForm: $('#hysteria-form'),
    hysAppServerInfo: $('#hys-app-server-info'),
    vpsCloudrunWarning: $('#vps-cloudrun-warning'),
    udpStep1StatusBanner: $('#udp-step1-status-banner'),
    udpStep1StatusTitle: $('#udp-step1-status-title'),
    udpStep1StatusDetail: $('#udp-step1-status-detail'),
    udpVpsSettingsCard: $('#udp-vps-settings-card'),
    btnLoadVpsInstaller: $('#btn-load-vps-installer'),
    udpVpsSettingsForm: $('#udp-vps-settings-form'),
    vpsPublicHost: $('#vps-public-host'),
    vpsUdpPort: $('#vps-udp-port'),
    vpsZivpnPort: $('#vps-zivpn-port'),
    vpsPortRange: $('#vps-port-range'),
    vpsZivpnObfs: $('#vps-zivpn-obfs'),
    vpsInstallerBox: $('#vps-installer-box'),
    vpsInstallerCmd: $('#vps-installer-cmd'),
    btnCopyVpsInstaller: $('#btn-copy-vps-installer'),
    btnHysAppDefault: $('#btn-hys-app-default'),
    btnHysGenCreds: $('#btn-hys-gen-creds'),
    hysName: $('#hys-name'),
    hysVersion: $('#hys-version'),
    hysHost: $('#hys-host'),
    hysPort: $('#hys-port'),
    hysUsername: $('#hys-username'),
    hysMport: $('#hys-mport'),
    hysEnableBinding: $('#hys-enable-binding'),
    hysStartPort: $('#hys-start-port'),
    hysEndPort: $('#hys-end-port'),
    hysExpiresDays: $('#hys-expires-days'),
    hysAuthLabel: $('#hys-auth-label'),
    hysSenderCounter: $('#hys-sender-counter'),
    hysReceiverCounter: $('#hys-receiver-counter'),
    hysInterval: $('#hys-interval'),
    hysBuffer: $('#hys-buffer'),
    hysMtu: $('#hys-mtu'),
    hysAuth: $('#hys-auth'),
    hysObfs: $('#hys-obfs'),
    hysObfsPass: $('#hys-obfs-pass'),
    hysSni: $('#hys-sni'),
    hysUp: $('#hys-up'),
    hysDown: $('#hys-down'),
    udpCreatedPreview: $('#udp-created-preview'),
    udpCreatedPreviewTitle: $('#udp-created-preview-title'),
    udpCreatedPreviewPre: $('#udp-created-preview-pre'),
    btnCopyUdpPreview: $('#btn-copy-udp-preview'),
    hysteriaTbody: $('#hysteria-tbody'),

    // Proxies & Sessions & IP Study
    btnDiscoverProxies: $('#btn-discover-proxies'),
    btnStopDiscover: $('#btn-stop-discover'),
    btnTestProxies: $('#btn-test-proxies'),
    btnRunBatch: $('#btn-run-batch'),
    btnClearProxies: $('#btn-clear-proxies'),
    btnDetectLocalIps: $('#btn-detect-local-ips'),
    btnResetExpiredProxies: $('#btn-reset-expired-proxies'),
    btnSaveAutoRefresh: $('#btn-save-auto-refresh'),
    discoverStatusText: $('#discover-status-text'),
    selectAutoRefresh: $('#select-auto-refresh'),
    inputDiscoverTarget: $('#input-discover-target'),
    proxyPoolForm: $('#proxy-pool-form'),
    proxyPoolInput: $('#proxy-pool-input'),
    proxiesTbody: $('#proxies-tbody'),
    sessionForm: $('#session-form'),
    sessName: $('#sess-name'),
    sessMethod: $('#sess-method'),
    sessProxy: $('#sess-proxy'),
    sessRotation: $('#sess-rotation'),
    sessLocalAddr: $('#sess-local-addr'),
    sessNotes: $('#sess-notes'),
    sessionsTbody: $('#sessions-tbody'),

    // Supervision des connexions
    supReceiverStatus: $('#sup-receiver-status'),
    btnSupRefresh: $('#btn-sup-refresh'),
    supKpiConnected: $('#sup-kpi-connected'),
    supKpiSessionsSub: $('#sup-kpi-sessions-sub'),
    supKpiDisconnected: $('#sup-kpi-disconnected'),
    supKpiUnknownSub: $('#sup-kpi-unknown-sub'),
    supKpiBlocked: $('#sup-kpi-blocked'),
    supKpiServersSub: $('#sup-kpi-servers-sub'),
    supKpiTraffic: $('#sup-kpi-traffic'),
    supKpiTrafficSub: $('#sup-kpi-traffic-sub'),
    supSearch: $('#sup-search'),
    supFilterGroup: $('#sup-filter-group'),
    supLimitBar: $('#sup-limit-bar'),
    supLimitTargetLabel: $('#sup-limit-target-label'),
    supLimitMbInput: $('#sup-limit-mb-input'),
    btnSupLimitCancel: $('#btn-sup-limit-cancel'),
    supAccountsTbody: $('#sup-accounts-tbody'),
    supServersTbody: $('#sup-servers-tbody'),
    supSessionsTbody: $('#sup-sessions-tbody'),
    supEventsTbody: $('#sup-events-tbody'),
    supAgentAccordion: $('#sup-agent-accordion'),
    btnSupLoadAgent: $('#btn-sup-load-agent'),
    supAgentInfo: $('#sup-agent-info'),
    supAgentUdp: $('#sup-agent-udp'),
    supAgentHttp: $('#sup-agent-http'),
    supAgentSecret: $('#sup-agent-secret'),
    supAgentFmt: $('#sup-agent-fmt'),
    supAgentScript: $('#sup-agent-script'),
    btnSupCopyAgent: $('#btn-sup-copy-agent'),
    btnUsageExport: $('#btn-usage-export'),
    btnUsageRefresh: $('#btn-usage-refresh'),
    usageKpiTotal: $('#usage-kpi-total'),
    usageKpiRxTxSub: $('#usage-kpi-rxtx-sub'),
    usageKpiToday: $('#usage-kpi-today'),
    usageKpiTzSub: $('#usage-kpi-tz-sub'),
    usageKpiMonth: $('#usage-kpi-month'),
    usageKpiOnlineSub: $('#usage-kpi-online-sub'),
    usageKpiAccounts: $('#usage-kpi-accounts'),
    usageKpiBlockedSub: $('#usage-kpi-blocked-sub'),
    usageTop5Grid: $('#usage-top5-grid'),
    usageSearch: $('#usage-search'),
    usageSort: $('#usage-sort'),
    usageFilterGroup: $('#usage-filter-group'),
    usageQuotaBar: $('#usage-quota-bar'),
    usageQuotaTargetLabel: $('#usage-quota-target-label'),
    usageQuotaMbInput: $('#usage-quota-mb-input'),
    usageQuotaPeriodSelect: $('#usage-quota-period-select'),
    btnUsageQuotaCancel: $('#btn-usage-quota-cancel'),
    usageResetBar: $('#usage-reset-bar'),
    usageResetTargetLabel: $('#usage-reset-target-label'),
    btnUsageResetConfirm: $('#btn-usage-reset-confirm'),
    btnUsageResetCancel: $('#btn-usage-reset-cancel'),
    usageAccountsTbody: $('#usage-accounts-tbody'),
    usageDetailPanel: $('#usage-detail-panel'),
    usageDetailTitle: $('#usage-detail-title'),
    usageDetailMeta: $('#usage-detail-meta'),
    btnUsageDetailQuota: $('#btn-usage-detail-quota'),
    btnUsageDetailReset: $('#btn-usage-detail-reset'),
    btnUsageDetailClose: $('#btn-usage-detail-close'),
    usageChart30dSvg: $('#usage-chart-30d-svg'),
    usageMonthsTbody: $('#usage-months-tbody'),
    usageSessionsTbody: $('#usage-sessions-tbody'),
    btnRunIpStudy: $('#btn-run-ip-study'),
    recMethodBox: $('#recommended-method-box'),
    recMethodTitle: $('#rec-method-title'),
    recMethodReason: $('#rec-method-reason'),
    ipMethodsAccordion: $('#ip-methods-accordion'),
    ipMethodsForm: $('#ip-methods-form'),
    cfgHttpProxy: $('#cfg-http-proxy'),
    cfgHttpsProxy: $('#cfg-https-proxy'),
    cfgSocks5Proxy: $('#cfg-socks5-proxy'),
    cfgResidentialProxy: $('#cfg-residential-proxy'),
    cfgMobileProxy: $('#cfg-mobile-proxy'),
    cfgRotationProxy: $('#cfg-rotation-proxy'),
    cfgRotationUrl: $('#cfg-rotation-url'),
    ipStudyTbody: $('#ip-study-tbody'),
    supabaseAccordion: $('#supabase-accordion'),
    pgAdminPanel: $('#pg-admin-panel'),
    pgStatusTitle: $('#pg-status-title'),
    pgStatusDetail: $('#pg-status-detail'),
    btnPgSync: $('#btn-pg-sync'),
    pgConnectForm: $('#pg-connect-form'),
    pgConnUrl: $('#pg-conn-url'),
    supabaseForm: $('#supabase-form'),
    supaUrl: $('#supa-url'),
    supaKey: $('#supa-key'),
    supaEnabled: $('#supa-enabled'),

    // Adjoints, Public Quotas & Audit (Admin)
    ybAdminPanel: $('#yb-admin-panel'),
    publicSettingsForm: $('#public-settings-form'),
    pubBotEnabled: $('#pub-bot-enabled'),
    pubWebEnabled: $('#pub-web-enabled'),
    pubDailyLimit: $('#pub-daily-limit'),
    pubMaxActive: $('#pub-max-active'),
    pubCooldown: $('#pub-cooldown'),
    pubSpamLimit: $('#pub-spam-limit'),
    ybUserForm: $('#yb-user-form'),
    ybUsersList: $('#yb-users-list'),
    ybPublicUsersTbody: $('#yb-public-users-tbody'),
    ybAuditTbody: $('#yb-audit-tbody'),
    btnRefreshVpnConns: $('#btn-refresh-vpn-conns'),
    vpnConnectionsTbody: $('#vpn-connections-tbody'),

    // Telegram
    tgAdminActions: $('#tg-admin-actions'),
    btnTgWebhookOn: $('#btn-tg-webhook-on'),
    btnTgWebhookOff: $('#btn-tg-webhook-off'),
    tgConfigured: $('#tg-configured'),
    tgMode: $('#tg-mode'),
    tgUsername: $('#tg-username'),
    tgWebhookUrl: $('#tg-webhook-url'),
    tgMsgCount: $('#tg-msg-count'),
    tgLastError: $('#tg-last-error'),
    kaStatusLine: $('#ka-status-line'),
    kaPingUrl: $('#ka-ping-url'),
    btnCopyPingUrl: $('#btn-copy-ping-url'),
    btnPingNow: $('#btn-ping-now'),

    // Logs & History
    btnClearLogs: $('#btn-clear-logs-view'),
    logTerminal: $('#log-terminal'),
    ybHistoryTbody: $('#yb-history-tbody'),
    operationsTbody: $('#operations-tbody'),

    // Runtime Env & Mobile Catalog
    runtimeEnvCard: $('#runtime-env-card'),
    btnReloadRuntimeEnv: $('#btn-reload-runtime-env'),
    runtimeSecretsGrid: $('#runtime-secrets-grid'),
    runtimeEnvForm: $('#runtime-env-form'),
    runtimeEnvFields: $('#runtime-env-fields'),
    mobileCatalogCard: $('#mobile-catalog-card'),
    mobileCatalogMeta: $('#mobile-catalog-meta'),
    mobileCatalogProtoFilter: $('#mobile-catalog-proto-filter'),
    btnRefreshMobileCatalog: $('#btn-refresh-mobile-catalog'),
    mobileTweakSelect: $('#mobile-tweak-select'),
    mobileServerSelect: $('#mobile-server-select'),
    btnTestMobileCatalog: $('#btn-test-mobile-catalog'),
    mobileTestResult: $('#mobile-test-result'),
    mobileTestTitle: $('#mobile-test-title'),
    mobileTestDetail: $('#mobile-test-detail'),
    mobileCatalogTbody: $('#mobile-catalog-tbody'),

    // Orange WRG
    wrgOrangeCard: $('#wrg-orange-card'),
    wrgMetaSummary: $('#wrg-meta-summary'),
    btnWrgProbeAll: $('#btn-wrg-probe-all'),
    btnWrgRefresh: $('#btn-wrg-refresh'),
    wrgAccountTitle: $('#wrg-account-title'),
    wrgAccountDetail: $('#wrg-account-detail'),
    wrgProbeBanner: $('#wrg-probe-banner'),
    wrgProbeTitle: $('#wrg-probe-title'),
    wrgProbeDetail: $('#wrg-probe-detail'),
    wrgRelaysTbody: $('#wrg-relays-tbody'),
    wrgImportForm: $('#wrg-import-form'),
    wrgImportJson: $('#wrg-import-json'),

    // Mobile Build (GitHub Actions)
    ghStatusCallout: $('#gh-status-callout'),
    ghStatusTitle: $('#gh-status-title'),
    ghStatusDetail: $('#gh-status-detail'),
    ghBuildForm: $('#gh-build-form'),
    ghTokenInput: $('#gh-token-input'),
    ghTokenBadge: $('#gh-token-badge'),
    btnGhClearToken: $('#btn-gh-clear-token'),
    ghOwnerInput: $('#gh-owner-input'),
    ghRepoInput: $('#gh-repo-input'),
    ghBranchInput: $('#gh-branch-input'),
    ghApiUrlInput: $('#gh-apiurl-input'),
    btnGhSave: $('#btn-gh-save'),
    btnGhTrigger: $('#btn-gh-trigger'),
    btnGhRefresh: $('#btn-gh-refresh'),
    ghRunMeta: $('#gh-run-meta'),
    ghOpenActionsLink: $('#gh-open-actions-link'),
    ghArtifactsBox: $('#gh-artifacts-box'),
    ghArtifactsButtons: $('#gh-artifacts-buttons'),
    ghJobsList: $('#gh-jobs-list'),
    ghRunsTbody: $('#gh-runs-tbody'),
  };

  let stateCache = {
    runner: { running: false, current_step: 'Inactif' },
    sessions: [],
    proxies: [],
    proxy_discovery: { discovering: false, status_text: 'Inactif', config: {} },
    servers: [],
    ip_study: { results: [] },
    accounts: [],
    operations: [],
    logs: [],
    ssh_host_presets: SSH_HOST_PRESETS,
  };
  let toastTimer = null;
  let ybToken = '';
  let currentUser = null;
  let activeView = 'dashboard';
  let selectedExportHost = 'm.batch.com';
  let ybProfilesCache = [];
  let ybHistoryCache = [];
  let ybUsersCache = [];
  let ybPublicUsersCache = [];
  let ybAuditLogsCache = [];
  let quotaCache = null;
  let supervisionOverviewCache = null;
  let supFilter = 'all';
  let supSearchQuery = '';
  let supLimitTargetUser = '';
  let usageListCache = null;
  let usageFilter = 'all';
  let usageSearchQuery = '';
  let usageSortBy = 'total';
  let usageSelectedUser = '';
  let usageQuotaTargetUser = '';
  let usageResetTargetUser = '';
  let hysteriaConfigsCache = [];
  let wrgCache = null;
  let ghBuildCache = null;
  let ghPollTimer = null;
  let udpServerInfoCache = null;
  let mobileCatalogCache = null;
  let runtimeEnvCache = null;
  let supEventSource = null;
  let logsWs = null;
  let wsReconnectTimer = null;
  let adminBackupTimer = null;
  let autoCloudRestoreChecked = false;
  let lastKnownAccountCount = -1;

  function showToast(text) {
    if (!el.toast) return;
    el.toast.textContent = text;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2400);
  }

  function showAlert(title, message, isError = false) {
    if (!el.alertBanner) return;
    el.alertTitle.textContent = title;
    el.alertBody.textContent = message;
    el.alertBanner.classList.toggle('error', isError);
    el.alertBanner.hidden = false;
  }

  el.alertClose?.addEventListener('click', () => {
    el.alertBanner.hidden = true;
  });

  function fmtTime(ts) {
    if (!ts) return '—';
    return new Date(ts * 1000).toLocaleTimeString('fr-FR', { hour12: false });
  }

  function fmtDateTime(ts) {
    if (!ts) return '—';
    return new Date(ts * 1000).toLocaleString('fr-FR');
  }

  function fmtRelative(msTs) {
    if (!msTs) return '—';
    const diffMin = Math.max(0, Math.round((Date.now() - msTs) / 60000));
    if (diffMin < 1) return "À l'instant";
    if (diffMin < 60) return `Il y a ${diffMin} min`;
    const diffH = Math.round(diffMin / 60);
    if (diffH < 24) return `Il y a ${diffH} h`;
    return `Il y a ${Math.round(diffH / 24)} j`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatBytes(bytes) {
    const n = Math.max(0, Number(bytes || 0));
    if (!Number.isFinite(n) || n < 1024) return `${Math.round(Number.isFinite(n) ? n : 0)} o`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} Ko`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} Mo`;
    if (n < 1024 * 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} Go`;
    return `${(n / (1024 * 1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} To`;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    if (m > 0) return `${m}m ${String(rem).padStart(2, '0')}s`;
    return `${rem}s`;
  }

  // --- Navigation & Mobile Sidebar ---
  function setMobileMenu(open) {
    if (!el.appSidebar || !el.sidebarBackdrop) return;
    el.appSidebar.classList.toggle('open', open);
    el.sidebarBackdrop.hidden = !open;
  }

  function switchView(viewName) {
    if (['adjoints', 'mobilebuild', 'tunnels'].includes(viewName) && currentUser?.role !== 'admin') {
      viewName = 'dashboard';
    }
    if (currentUser?.role === 'public' && ['proxies', 'telegram', 'logs', 'supervision'].includes(viewName)) {
      viewName = 'dashboard';
    }
    if (!VIEW_TITLES[viewName]) viewName = 'dashboard';
    activeView = viewName;

    $$('.view-section').forEach((sec) => {
      sec.hidden = sec.id !== `view-${viewName}`;
    });
    $$('.nav-item[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });
    if (el.currentViewTitle) {
      el.currentViewTitle.textContent = VIEW_TITLES[viewName];
    }
    if (viewName === 'supervision' && currentUser?.role !== 'public') {
      refreshSupervision().catch(() => {});
    }
    if (viewName === 'usage') {
      loadUsageView().catch(() => {});
    }
    if (viewName === 'tunnels' && currentUser?.role === 'admin') {
      loadVlessWsPanel().catch(() => {});
    }
    if (viewName === 'mobilebuild' && currentUser?.role === 'admin') {
      loadGithubBuildStatus().catch(() => {});
    }
    setMobileMenu(false);
  }

  el.btnMobileMenu?.addEventListener('click', () => {
    setMobileMenu(!el.appSidebar.classList.contains('open'));
  });
  el.sidebarBackdrop?.addEventListener('click', () => setMobileMenu(false));

  document.addEventListener('click', (ev) => {
    const navBtn = ev.target instanceof Element ? ev.target.closest('[data-view]') : null;
    if (navBtn) {
      switchView(navBtn.getAttribute('data-view'));
      return;
    }
    const goBtn = ev.target instanceof Element ? ev.target.closest('[data-go-view]') : null;
    if (goBtn) {
      switchView(goBtn.getAttribute('data-go-view'));
    }
  });

  // --- SSH Host Selectors Sync ---
  function setExportHost(host) {
    const clean = (host || 'm.batch.com').trim() || 'm.batch.com';
    selectedExportHost = clean;
    if (el.exportSshHostCreate && el.exportSshHostCreate.value !== clean) {
      el.exportSshHostCreate.value = clean;
    }
    if (el.exportSshHostAccounts && el.exportSshHostAccounts.value !== clean) {
      el.exportSshHostAccounts.value = clean;
    }
    if (el.kpiConfigsSub) {
      el.kpiConfigsSub.textContent = `Host : ${clean}`;
    }
    if (stateCache.runner?.last_created_account) {
      renderLatestAccount(stateCache.runner.last_created_account, stateCache.runner.last_duration_sec);
    }
    renderAccounts(stateCache.accounts || []);
  }

  el.exportSshHostCreate?.addEventListener('change', () => {
    setExportHost(el.exportSshHostCreate.value);
    showToast(`SSH Host d'export : ${selectedExportHost}`);
  });

  el.exportSshHostAccounts?.addEventListener('change', () => {
    setExportHost(el.exportSshHostAccounts.value);
    showToast(`SSH Host d'export : ${selectedExportHost}`);
  });

  el.ybSshHostPreset?.addEventListener('change', () => {
    const val = el.ybSshHostPreset.value;
    if (val === '__custom__') {
      el.ybHostInput?.focus();
      return;
    }
    if (el.ybHostInput) el.ybHostInput.value = val;
    if (el.ybFrontInput) el.ybFrontInput.value = val;
  });

  el.ybHostInput?.addEventListener('input', () => {
    const val = el.ybHostInput.value.trim();
    if (el.ybFrontInput) el.ybFrontInput.value = val;
    if (el.ybSshHostPreset) {
      el.ybSshHostPreset.value = SSH_HOST_PRESETS.includes(val) ? val : '__custom__';
    }
  });

  function populateHostSelectors(presets) {
    const list = Array.isArray(presets) && presets.length ? presets : SSH_HOST_PRESETS;
    if (el.exportSshHostCreate) {
      el.exportSshHostCreate.innerHTML = list.map((h) => `<option value="${escapeHtml(h)}">${escapeHtml(h)}</option>`).join('');
      el.exportSshHostCreate.value = list.includes(selectedExportHost) ? selectedExportHost : list[0];
    }
    if (el.exportSshHostAccounts) {
      el.exportSshHostAccounts.innerHTML = list.map((h) => `<option value="${escapeHtml(h)}">Host : ${escapeHtml(h)}</option>`).join('');
      el.exportSshHostAccounts.value = list.includes(selectedExportHost) ? selectedExportHost : list[0];
    }
    if (el.ybSshHostPreset) {
      el.ybSshHostPreset.innerHTML =
        list.map((h, idx) => `<option value="${escapeHtml(h)}">${escapeHtml(h)}${idx === 0 ? ' (Défaut)' : ''}</option>`).join('') +
        '<option value="__custom__">Autre hôte personnalisé...</option>';
    }
  }

  // --- Auth & Workspace Lock ---
  function resetWorkspaceData() {
    stateCache = {
      runner: { running: false, current_step: 'Inactif' },
      sessions: [],
      proxies: [],
      proxy_discovery: { discovering: false, status_text: 'Inactif', config: {} },
      servers: [],
      ip_study: { results: [] },
      accounts: [],
      operations: [],
      logs: [],
      ssh_host_presets: SSH_HOST_PRESETS,
    };
    ybProfilesCache = [];
    ybHistoryCache = [];
    ybUsersCache = [];
    ybPublicUsersCache = [];
    ybAuditLogsCache = [];
    quotaCache = null;
    supervisionOverviewCache = null;
    hysteriaConfigsCache = [];
    supLimitTargetUser = '';
    if (el.latestAccountBox) el.latestAccountBox.hidden = true;
    if (el.accountsSummaryTbody) el.accountsSummaryTbody.innerHTML = '';
    if (el.accountsList) el.accountsList.innerHTML = '';
    if (el.proxiesTbody) el.proxiesTbody.innerHTML = '';
    if (el.sessionsTbody) el.sessionsTbody.innerHTML = '';
    if (el.operationsTbody) el.operationsTbody.innerHTML = '';
    if (el.logTerminal) el.logTerminal.innerHTML = '';
    if (el.ybProfilesTbody) el.ybProfilesTbody.innerHTML = '';
    if (el.ybHistoryTbody) el.ybHistoryTbody.innerHTML = '';
    if (el.ybUsersList) el.ybUsersList.innerHTML = '';
    if (el.ybPublicUsersTbody) el.ybPublicUsersTbody.innerHTML = '';
    if (el.ybAuditTbody) el.ybAuditTbody.innerHTML = '';
    if (el.hysteriaTbody) el.hysteriaTbody.innerHTML = '';
    if (el.supAccountsTbody) el.supAccountsTbody.innerHTML = '';
    if (el.supServersTbody) el.supServersTbody.innerHTML = '';
    if (el.supSessionsTbody) el.supSessionsTbody.innerHTML = '';
    if (el.supEventsTbody) el.supEventsTbody.innerHTML = '';
    if (el.supLimitBar) el.supLimitBar.hidden = true;
    if (el.supAgentInfo) el.supAgentInfo.hidden = true;
    usageListCache = null;
    usageSelectedUser = '';
    usageQuotaTargetUser = '';
    usageResetTargetUser = '';
    if (el.usageAccountsTbody) el.usageAccountsTbody.innerHTML = '';
    if (el.usageTop5Grid) el.usageTop5Grid.innerHTML = '';
    if (el.usageDetailPanel) el.usageDetailPanel.hidden = true;
    if (el.usageQuotaBar) el.usageQuotaBar.hidden = true;
    if (el.usageResetBar) el.usageResetBar.hidden = true;
    if (el.proxyPoolInput) el.proxyPoolInput.value = '';
  }

  function applyAuthLockState(authenticated, user = null) {
    currentUser = authenticated ? user : null;
    const isAdmin = authenticated && user?.role === 'admin';
    const isAdjoint = authenticated && user?.role === 'adjoint';
    const isPublic = authenticated && user?.role === 'public';
    if (el.authGate) el.authGate.hidden = authenticated;
    if (el.appWorkspace) el.appWorkspace.hidden = !authenticated;

    if (!authenticated) {
      if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
      }
      if (logsWs) {
        logsWs.onclose = null;
        logsWs.close();
        logsWs = null;
      }
      if (supEventSource) {
        supEventSource.close();
        supEventSource = null;
      }
      if (ghPollTimer) {
        clearTimeout(ghPollTimer);
        ghPollTimer = null;
      }
      ghBuildCache = null;
      resetWorkspaceData();
      return;
    }

    const roleTag = isAdmin ? 'Admin' : isAdjoint ? 'Adjoint' : 'Public';
    if (el.ybWho) el.ybWho.textContent = `${user.username} · ${roleTag}`;
    if (el.heroWelcomeTitle) el.heroWelcomeTitle.textContent = `Bienvenue, ${user.username} !`;

    if (el.navAdjoints) el.navAdjoints.hidden = !isAdmin;
    if (el.navTunnels) el.navTunnels.hidden = !isAdmin;
    if (el.navMobileBuild) el.navMobileBuild.hidden = !isAdmin;
    if (el.btnOpenMobileBuild) el.btnOpenMobileBuild.hidden = !isAdmin;
    if (el.ybAdminPanel) el.ybAdminPanel.hidden = !isAdmin;
    if (el.supAgentAccordion) el.supAgentAccordion.hidden = !isAdmin;
    if (el.btnUsageExport) el.btnUsageExport.hidden = !isAdmin;
    if (el.btnUsageDetailQuota) el.btnUsageDetailQuota.hidden = isPublic;
    if (el.btnUsageDetailReset) el.btnUsageDetailReset.hidden = !isAdmin;
    if (el.btnDownloadZip) el.btnDownloadZip.hidden = !isAdmin;
    if (el.btnRunBatch) el.btnRunBatch.hidden = isPublic;
    if (el.createLoopBar) el.createLoopBar.hidden = isPublic;
    if (el.kpiConnectedCard) el.kpiConnectedCard.hidden = isPublic;
    if (el.proxyPoolForm) el.proxyPoolForm.hidden = !isAdmin;
    if (el.ipMethodsAccordion) el.ipMethodsAccordion.hidden = !isAdmin;
    if (el.supabaseAccordion) el.supabaseAccordion.hidden = !isAdmin;
    if (el.pgAdminPanel) el.pgAdminPanel.hidden = !isAdmin;
    if (el.udpVpsSettingsCard) el.udpVpsSettingsCard.hidden = !isAdmin;
    if (el.udpStep1StatusBanner) el.udpStep1StatusBanner.hidden = isAdmin;
    if (el.tgAdminActions) el.tgAdminActions.hidden = !isAdmin;

    if (el.navProxies) el.navProxies.hidden = isPublic;
    if (el.navSupervision) el.navSupervision.hidden = isPublic;
    if (el.navTelegram) el.navTelegram.hidden = isPublic;
    if (el.navLogs) el.navLogs.hidden = isPublic;
    if (el.btnRecentSeeAll) el.btnRecentSeeAll.hidden = isPublic;
    if (el.createAdvancedAccordion) el.createAdvancedAccordion.hidden = isPublic;
    if (el.btnSampleNpvs) el.btnSampleNpvs.hidden = isPublic;
    if (el.btnSampleDark) el.btnSampleDark.hidden = isPublic;
    if (el.dashLiveCard) el.dashLiveCard.hidden = isPublic;
    if (el.dashPersistenceAlert && !isAdmin) el.dashPersistenceAlert.hidden = true;
    if (el.fbSyncCallout) el.fbSyncCallout.hidden = isPublic;
    if (el.btnFbAuth) el.btnFbAuth.hidden = isPublic;
    if (el.btnFbAuthSide) el.btnFbAuthSide.hidden = isPublic;
    if (el.btnFbSync) el.btnFbSync.hidden = isPublic;
    if (el.btnFbRestore) el.btnFbRestore.hidden = !isAdmin || !window.DanaelFirebase?.getStatus().signedIn;

    if (isPublic && el.tgSidebarStatus) {
      el.tgSidebarStatus.textContent = user.telegramChatId ? `Telegram ID : ${user.telegramChatId}` : 'Compte Web public';
    }
    if (isPublic && el.envSummary) {
      el.envSummary.textContent = 'Espace public isolé';
    }

    if (isAdmin) {
      el.btnQuickRole?.setAttribute('data-go-view', 'adjoints');
      if (el.quickRoleLabel) el.quickRoleLabel.textContent = 'Gérer les adjoints';
      el.btnQuickExport?.setAttribute('data-auth-dl', '/api/project/export-zip');
      el.btnQuickExport?.setAttribute('data-filename', 'youngboy-engine-fixed_8-2.zip');
      el.btnQuickExport?.removeAttribute('data-go-view');
      if (el.quickExportLabel) el.quickExportLabel.textContent = 'Télécharger Projet';
      if (el.btnRoleSpaceGo) {
        el.btnRoleSpaceGo.textContent = 'Gérer les adjoints →';
        el.btnRoleSpaceGo.setAttribute('data-go-view', 'adjoints');
      }
    } else {
      el.btnQuickRole?.setAttribute('data-go-view', 'accounts');
      if (el.quickRoleLabel) el.quickRoleLabel.textContent = 'Mes comptes SSH';
      el.btnQuickExport?.removeAttribute('data-auth-dl');
      el.btnQuickExport?.removeAttribute('data-filename');
      el.btnQuickExport?.setAttribute('data-go-view', 'configs');
      if (el.quickExportLabel) el.quickExportLabel.textContent = 'Exporter .npvs / .dark';
      if (el.btnRoleSpaceGo) {
        el.btnRoleSpaceGo.textContent = 'Accéder à mes configs →';
        el.btnRoleSpaceGo.setAttribute('data-go-view', 'configs');
      }
    }
  }

  async function api(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (ybToken) headers.Authorization = `Bearer ${ybToken}`;
    const resp = await fetch(url, {
      ...options,
      headers,
      credentials: 'same-origin',
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 401) {
      ybToken = '';
      applyAuthLockState(false);
      if (el.ybLoginBox) el.ybLoginBox.hidden = false;
      if (el.ybSetupBox) el.ybSetupBox.hidden = true;
      if (el.ybAccessSub) el.ybAccessSub.textContent = 'Session requise — veuillez vous connecter.';
      throw new Error(data.error || data.detail || 'Authentification requise.');
    }
    if (!resp.ok) {
      throw new Error(data.detail || data.error || `Erreur HTTP ${resp.status}`);
    }
    return data;
  }

  function saveDownloadedBlob(blob, filename) {
    const safeName = String(filename || 'export.bin').replace(/[^\w.-]/g, '_');
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 20000);
    return safeName;
  }

  async function downloadAuthenticated(url, fallbackName = 'export.bin', triggerEl = null) {
    const origText = triggerEl ? triggerEl.textContent : '';
    if (triggerEl && triggerEl instanceof HTMLButtonElement) {
      triggerEl.disabled = true;
      triggerEl.textContent = 'Téléchargement...';
    }
    try {
      const headers = {};
      if (ybToken) headers.Authorization = `Bearer ${ybToken}`;
      const resp = await fetch(url, { headers, credentials: 'same-origin' });
      if (resp.status === 401) {
        ybToken = '';
        applyAuthLockState(false);
        if (el.ybLoginBox) el.ybLoginBox.hidden = false;
        showAlert('Connexion requise', 'Veuillez vous reconnecter pour télécharger ce fichier.', true);
        return;
      }
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        showAlert('Téléchargement refusé', errData.detail || errData.error || `Erreur HTTP ${resp.status}`, true);
        return;
      }
      const cd = resp.headers.get('Content-Disposition') || '';
      const fnMatch = cd.match(/filename="?([^";]+)"?/i);
      const filename = fnMatch ? fnMatch[1] : fallbackName;
      const blob = await resp.blob();
      saveDownloadedBlob(blob, filename);
    } catch (err) {
      showAlert('Téléchargement impossible', err?.message || 'Erreur réseau lors du téléchargement.', true);
    } finally {
      if (triggerEl && triggerEl instanceof HTMLButtonElement) {
        triggerEl.disabled = false;
        triggerEl.textContent = origText;
      }
    }
  }

  async function downloadGithubArtifactChunked(runId, artifactId, requestedFile, fallbackName, btn = null) {
    const origText = btn ? btn.textContent : '';
    if (btn && btn instanceof HTMLButtonElement) {
      if (btn.dataset.downloading === '1') return;
      btn.dataset.downloading = '1';
      btn.disabled = true;
      btn.textContent = 'Préparation du fichier...';
    }
    try {
      const prep = await api(
        `/api/github-build/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(artifactId)}/prepare`,
        {
          method: 'POST',
          body: JSON.stringify({ file: requestedFile || '' }),
        }
      );
      const totalSize = Number(prep.sizeBytes || 0);
      const chunkSize = Math.max(512 * 1024, Number(prep.chunkSize || 6 * 1024 * 1024));
      const chunks = [];
      let offset = 0;

      while (offset < totalSize) {
        const len = Math.min(chunkSize, totalSize - offset);
        const headers = {};
        if (ybToken) headers.Authorization = `Bearer ${ybToken}`;
        const chunkUrl = `/api/github-build/downloads/${encodeURIComponent(prep.fileId)}/chunk?offset=${offset}&length=${len}`;
        const resp = await fetch(chunkUrl, { headers, credentials: 'same-origin' });
        if (resp.status === 401) {
          ybToken = '';
          applyAuthLockState(false);
          if (el.ybLoginBox) el.ybLoginBox.hidden = false;
          showAlert('Connexion requise', 'Veuillez vous reconnecter pour télécharger ce fichier.', true);
          return;
        }
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          throw new Error(errData.detail || errData.error || `Erreur HTTP ${resp.status}`);
        }
        const part = new Uint8Array(await resp.arrayBuffer());
        if (part.byteLength === 0) break;
        chunks.push(part);
        offset += part.byteLength;
        if (btn && btn instanceof HTMLButtonElement && totalSize > 0) {
          const pct = Math.min(100, Math.round((offset / totalSize) * 100));
          btn.textContent = `Téléchargement ${pct}%...`;
        }
      }

      const blob = new Blob(chunks, { type: prep.contentType || 'application/octet-stream' });
      const savedName = saveDownloadedBlob(blob, prep.filename || fallbackName || 'YoungBoyVPN.apk');
      showToast(`Téléchargement lancé : ${savedName}`);
    } catch (err) {
      showAlert('Téléchargement impossible', err?.message || 'Erreur lors du téléchargement du fichier.', true);
    } finally {
      if (btn && btn instanceof HTMLButtonElement) {
        delete btn.dataset.downloading;
        btn.disabled = false;
        btn.textContent = origText;
      }
    }
  }

  document.addEventListener('click', (ev) => {
    const ghBtn = ev.target instanceof Element ? ev.target.closest('[data-gh-run]') : null;
    if (ghBtn) {
      const runId = ghBtn.getAttribute('data-gh-run');
      const artId = ghBtn.getAttribute('data-gh-art');
      if (runId && artId) {
        ev.preventDefault();
        const reqFile = ghBtn.getAttribute('data-gh-file') || '';
        const fn = ghBtn.getAttribute('data-filename') || 'YoungBoyVPN.apk';
        void downloadGithubArtifactChunked(runId, artId, reqFile, fn, ghBtn);
        return;
      }
    }
    const target = ev.target instanceof Element ? ev.target.closest('[data-auth-dl]') : null;
    if (!target) return;
    const dlUrl = target.getAttribute('data-auth-dl');
    if (!dlUrl) return;
    ev.preventDefault();
    const fn = target.getAttribute('data-filename') || 'export.bin';
    void downloadAuthenticated(dlUrl, fn, target);
  });

  async function copyText(value) {
    try {
      await navigator.clipboard.writeText(value);
      showToast('Copié dans le presse-papiers');
    } catch {
      showToast('Copie manuelle requise');
    }
  }

  // --- Dashboard Metrics, Chart & Timeline ---
  function renderDashboardMetrics() {
    const role = currentUser?.role;
    const isAdmin = role === 'admin';
    const q = quotaCache || stateCache.quota || null;
    const accounts = stateCache.accounts || [];
    const proxies = stateCache.proxies || [];
    const availProxies = proxies.filter((p) => !p.restricted && p.status === 'Disponible').length;

    if (el.kpiAdjoints) {
      if (isAdmin) {
        el.kpiAdjoints.textContent = String(ybUsersCache.length);
        if (el.kpiAdjointsLabel) el.kpiAdjointsLabel.textContent = 'Adjoints';
        if (el.kpiAdjointsSub) {
          const activeAdj = ybUsersCache.filter((u) => u.active).length;
          el.kpiAdjointsSub.textContent = `${activeAdj} actif(s) · ${ybPublicUsersCache.length} public(s)`;
        }
      } else if (q) {
        el.kpiAdjoints.textContent = `${q.dailyUsed} / ${q.dailyLimit}`;
        if (el.kpiAdjointsLabel) el.kpiAdjointsLabel.textContent = 'Quota du jour';
        if (el.kpiAdjointsSub) el.kpiAdjointsSub.textContent = `Total : ${q.totalCreations ?? 0} créé(s)`;
      } else {
        el.kpiAdjoints.textContent = role === 'public' ? 'Public' : 'Adjoint';
        if (el.kpiAdjointsLabel) el.kpiAdjointsLabel.textContent = 'Espace isolé';
        if (el.kpiAdjointsSub) el.kpiAdjointsSub.textContent = currentUser?.username || '';
      }
    }
    if (el.kpiAccounts) el.kpiAccounts.textContent = String(accounts.length);
    if (el.kpiConfigs) el.kpiConfigs.textContent = String(ybProfilesCache.length);
    if (el.kpiConfigsSub) el.kpiConfigsSub.textContent = `Host : ${selectedExportHost}`;

    if (isAdmin || !q) {
      if (el.kpiProxies) el.kpiProxies.textContent = String(availProxies);
      if (el.kpiProxiesLabel) el.kpiProxiesLabel.textContent = 'Proxys disponibles';
      if (el.kpiBestServer) el.kpiBestServer.textContent = `${proxies.length} au pool`;
    } else {
      if (el.kpiProxies) el.kpiProxies.textContent = `${q.activeUsed} / ${q.maxActive}`;
      if (el.kpiProxiesLabel) el.kpiProxiesLabel.textContent = 'Limite actifs';
      if (el.kpiBestServer) {
        el.kpiBestServer.textContent =
          q.remainingCooldownSec > 0 ? `Cooldown ${q.remainingCooldownSec}s` : 'Conservation 4j';
      }
    }

    const supSt = supervisionOverviewCache?.stats;
    const liveDl = Number(supSt?.totalDownloadMbps || 0);
    const liveUl = Number(supSt?.totalUploadMbps || 0);
    if (el.kpiConnected) el.kpiConnected.textContent = String(supSt?.connectedCount ?? 0);
    if (el.kpiConnectedSub) {
      el.kpiConnectedSub.textContent = `${supSt?.activeSessionsCount ?? 0} session(s) · ↓${liveDl.toFixed(2)} / ↑${liveUl.toFixed(2)} Mbps`;
    }

    renderPersistenceAlert();
    renderDashboardLivePanel();
    renderActivityChart();
    renderRecentTimeline();
  }

  function renderPersistenceAlert() {
    if (!el.dashPersistenceAlert) return;
    if (currentUser?.role !== 'admin') {
      el.dashPersistenceAlert.hidden = true;
      return;
    }
    const pgConnected = Boolean(stateCache.postgres?.connected);
    const fbSignedIn = Boolean(window.DanaelFirebase?.getStatus().signedIn);
    el.dashPersistenceAlert.hidden = pgConnected || fbSignedIn;
  }

  function renderDashboardLivePanel() {
    if (!el.dashLiveCard) return;
    if (!currentUser || currentUser.role === 'public') {
      el.dashLiveCard.hidden = true;
      return;
    }
    el.dashLiveCard.hidden = false;
    const ov = supervisionOverviewCache || {};
    const st = ov.stats || {};
    const dl = Number(st.totalDownloadMbps || 0);
    const ul = Number(st.totalUploadMbps || 0);
    if (el.dashLiveCount) el.dashLiveCount.textContent = `${st.connectedCount ?? 0} connecté(s) · ${st.activeSessionsCount ?? 0} session(s)`;
    if (el.dashLiveDl) el.dashLiveDl.textContent = `↓ ${dl.toFixed(2)} Mbps`;
    if (el.dashLiveUl) el.dashLiveUl.textContent = `↑ ${ul.toFixed(2)} Mbps`;

    if (!el.dashLiveTbody) return;
    const sessions = Array.isArray(ov.sessions) ? ov.sessions : [];
    const accMap = new Map((Array.isArray(ov.accounts) ? ov.accounts : []).map((a) => [a.sshUsername, a]));
    if (!sessions.length) {
      el.dashLiveTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucune session temps réel active (YoungBoy App, UDP Custom/ZIVPN ou VPS HMAC).</td></tr>';
      return;
    }
    el.dashLiveTbody.innerHTML = sessions
      .map((s) => {
        const acc = accMap.get(s.sshUsername);
        const sDl = Number(s.downloadMbps || 0).toFixed(2);
        const sUl = Number(s.uploadMbps || 0).toFixed(2);
        const pingTxt = s.pingMs != null ? `${s.pingMs} ms` : '—';
        const sessBytes = (Number(s.rxBytes || 0) + Number(s.txBytes || 0));
        const totalBytes = acc ? Number(acc.totalBytes || sessBytes) : sessBytes;
        const engineMeta = [s.serverHost || s.serverId || '—', s.platform || '', s.engine || ''].filter(Boolean).join(' · ');
        return `
          <tr>
            <td><strong>${escapeHtml(s.sshUsername)}</strong></td>
            <td class="tabular-nums">${escapeHtml(engineMeta)}</td>
            <td class="num tabular-nums"><strong>↓ ${sDl}</strong> / ↑ ${sUl} Mbps</td>
            <td class="num tabular-nums">${escapeHtml(pingTxt)}</td>
            <td class="num tabular-nums">${escapeHtml(formatBytes(sessBytes))} <span class="muted-meta">/ ${escapeHtml(formatBytes(totalBytes))}</span></td>
            <td><span class="sup-badge ${s.uncertain ? 'sup-unknown' : 'sup-connected'}">${s.uncertain ? 'INCERTAIN' : 'CONNECTÉ'}</span></td>
          </tr>
        `;
      })
      .join('');
  }

  function renderActivityChart() {
    const svg = el.activityChartSvg;
    if (!svg) return;
    const days = Number(el.chartRangeSelect?.value || 7);
    const now = new Date();
    const buckets = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      buckets.push({ key, label, count: 0 });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));

    for (const acc of stateCache.accounts || []) {
      const ms = Number(acc.created_at || 0) * 1000;
      if (!ms) continue;
      const d = new Date(ms);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (map.has(key)) map.get(key).count += 1;
    }
    for (const prof of ybProfilesCache || []) {
      const ms = Number(prof.created || 0);
      if (!ms) continue;
      const d = new Date(ms);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (map.has(key)) map.get(key).count += 1;
    }

    const maxVal = Math.max(4, ...buckets.map((b) => b.count));
    const W = 560;
    const H = 200;
    const padL = 36;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const pts = buckets.map((b, i) => {
      const x = buckets.length > 1 ? padL + (i / (buckets.length - 1)) * plotW : padL + plotW / 2;
      const y = padT + plotH - (b.count / maxVal) * plotH;
      return { x, y, ...b };
    });

    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

    const yTicks = [0, Math.round(maxVal / 2), maxVal];
    const gridLines = yTicks
      .map((val) => {
        const y = padT + plotH - (val / maxVal) * plotH;
        return `
          <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-dasharray="3 3" />
          <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="11" font-family="JetBrains Mono">${val}</text>
        `;
      })
      .join('');

    const xLabels = pts
      .map(
        (p) => `
          <line x1="${p.x.toFixed(1)}" y1="${padT}" x2="${p.x.toFixed(1)}" y2="${padT + plotH}" stroke="#1e293b" stroke-opacity="0.5" />
          <text x="${p.x.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#94a3b8" font-size="11" font-family="JetBrains Mono">${escapeHtml(p.label)}</text>
        `
      )
      .join('');

    const dots = pts
      .map(
        (p) => `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#818cf8" stroke="#0f172a" stroke-width="2">
            <title>${escapeHtml(p.label)} : ${p.count} création(s)</title>
          </circle>
        `
      )
      .join('');

    svg.innerHTML = `
      <defs>
        <linearGradient id="chartAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#6366f1" stop-opacity="0.4"/>
          <stop offset="100%" stop-color="#6366f1" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${gridLines}
      ${xLabels}
      <path d="${areaD}" fill="url(#chartAreaGrad)" />
      <path d="${lineD}" fill="none" stroke="#818cf8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      ${dots}
    `;
  }

  function renderRecentTimeline() {
    if (!el.recentActivityList) return;
    const events = [];

    for (const h of ybHistoryCache.slice(0, 6)) {
      const actionMap = {
        created: ['ok', `Config .${h.app || 'npvs'} créée`, `${h.label} · par ${h.ownerName || 'admin'}`],
        exported: ['info', `Export .${h.app || 'npvs'}`, `${h.label} · par ${h.ownerName || 'admin'}`],
        expired: ['warn', 'Expiration auto (4j)', `${h.label} supprimée`],
        deleted: ['err', 'Configuration supprimée', `${h.label}`],
        adjoint_created: ['info', 'Adjoint créé', `${h.label}`],
      };
      const [cls, title, sub] = actionMap[h.action] || ['info', h.action, h.label || ''];
      events.push({ ts: Number(h.ts || 0), cls, title, sub });
    }

    for (const op of (stateCache.operations || []).slice(0, 6)) {
      const cls = op.status === 'success' ? 'ok' : op.status === 'error' ? 'err' : op.status === 'restricted' ? 'warn' : 'info';
      const title = op.status === 'success' ? `Compte SSH créé (${op.username || 'Danael'})` : `Opération ${op.status}`;
      const sub = `${op.server_selected || op.session_name || ''}${op.public_ip ? ` · IP ${op.public_ip}` : ''}`;
      events.push({ ts: Number(op.started_at || 0) * 1000, cls, title, sub });
    }

    events.sort((a, b) => b.ts - a.ts);
    const top = events.slice(0, 4);
    if (!top.length) {
      el.recentActivityList.innerHTML = '<div class="empty-box">Aucune activité récente.</div>';
      return;
    }

    el.recentActivityList.innerHTML = top
      .map(
        (ev) => `
          <div class="timeline-item">
            <div class="timeline-main">
              <span class="timeline-dot ${ev.cls}"></span>
              <div>
                <div class="timeline-title">${escapeHtml(ev.title)}</div>
                <div class="timeline-sub">${escapeHtml(ev.sub)}</div>
              </div>
            </div>
            <span class="timeline-time">${escapeHtml(fmtRelative(ev.ts))}</span>
          </div>
        `
      )
      .join('');
  }

  el.chartRangeSelect?.addEventListener('change', renderActivityChart);

  // --- Runner & Accounts & Tables ---
  function renderRunner() {
    const running = Boolean(stateCache.runner?.running);
    if (el.runnerState) el.runnerState.textContent = running ? 'Actif (création)' : 'Moteur prêt';
    if (el.runnerStep) el.runnerStep.textContent = stateCache.runner?.current_step || 'Veille active';
    if (el.topbarEngineStatus) el.topbarEngineStatus.textContent = running ? 'En cours' : 'En ligne';
    if (el.sideStatusDot) el.sideStatusDot.classList.toggle('busy', running);
    if (el.btnAutoCreate) el.btnAutoCreate.disabled = running;
    if (el.btnStart) el.btnStart.disabled = running;
    if (el.btnRunBatch) el.btnRunBatch.disabled = running;
    if (el.btnRunCreateLoop) el.btnRunCreateLoop.disabled = running;
    if (el.btnStop) el.btnStop.disabled = !running;
    if (el.btnTopAction) {
      el.btnTopAction.textContent = running ? 'Arrêter' : 'Créer un compte';
      el.btnTopAction.className = running ? 'btn btn-danger' : 'btn btn-primary';
    }
    if (stateCache.runner?.last_created_account) {
      renderLatestAccount(stateCache.runner.last_created_account, stateCache.runner.last_duration_sec);
    }
  }

  function renderIpStudy(study) {
    const results = study?.results || [];
    const rec = study?.recommended_method;
    if (rec && el.recMethodBox) {
      el.recMethodTitle.textContent = `Sélection automatique : ${rec.method} (${rec.latency_ms ?? '—'} ms)`;
      el.recMethodReason.textContent = rec.reason;
      el.recMethodBox.hidden = false;
    } else if (el.recMethodBox) {
      el.recMethodBox.hidden = true;
    }
    if (!el.ipStudyTbody) return;
    if (!results.length) {
      el.ipStudyTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucun test exécuté.</td></tr>';
      return;
    }
    el.ipStudyTbody.innerHTML = results
      .map((r) => {
        const resStr = String(r.test_result || '');
        const cls = resStr.startsWith('SUCCÈS') ? 'status-ok' : resStr.startsWith('ÉCHEC') ? 'status-err' : 'status-muted';
        return `
          <tr class="${r.auto_selected ? 'row-recommended' : ''}">
            <td><strong>${escapeHtml(r.method)}</strong></td>
            <td class="tabular-nums">${escapeHtml(r.public_ip)}</td>
            <td class="num">${r.latency_ms != null ? `${r.latency_ms} ms` : '—'}</td>
            <td class="num">${r.stability_pct != null ? `${r.stability_pct}%` : '—'}</td>
            <td>${escapeHtml(r.availability)}</td>
            <td><span class="status-text ${cls}">${escapeHtml(resStr)}</span></td>
          </tr>
        `;
      })
      .join('');
  }

  function renderServers(servers) {
    if (!el.serversTbody) return;
    if (!servers || !servers.length) {
      el.serversTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Cliquez sur « Tester serveurs » pour évaluer le débit et la stabilité Smart Server.</td></tr>';
      return;
    }
    el.serversTbody.innerHTML = servers
      .map((s) => {
        const pingTxt = s.latency_ms != null ? `${s.latency_ms} ms` : '—';
        const stabTxt = s.stability_pct != null ? `${s.stability_pct}%` : '—';
        const statusClass = s.recommended ? 'status-ok' : s.available ? 'status-muted' : 'status-err';
        const qual = s.quality_label || (s.available ? 'Disponible' : 'Hors ligne');
        const statusLabel = s.recommended ? `Recommandé · ${qual}` : s.available ? qual : s.error || 'Hors ligne';
        return `
          <tr class="${s.recommended ? 'row-recommended' : ''}">
            <td><strong>${escapeHtml(s.name)}</strong> · ${escapeHtml(s.city || '')}</td>
            <td class="tabular-nums">${escapeHtml(s.domain)}</td>
            <td class="num">${escapeHtml(pingTxt)} · ${escapeHtml(stabTxt)}</td>
            <td class="num">${s.mbps != null ? `${s.mbps} Mbps` : '—'}</td>
            <td class="num">${s.speed_score != null ? escapeHtml(String(s.speed_score)) : '—'}</td>
            <td><span class="status-text ${statusClass}">${escapeHtml(statusLabel)}</span></td>
          </tr>
        `;
      })
      .join('');
  }

  function renderSessions(sessions) {
    if (el.selectSession) {
      const prev = el.selectSession.value;
      el.selectSession.innerHTML = sessions
        .map((s) => `<option value="${s.id}">${escapeHtml(s.name)}${s.last_public_ip ? ` (${escapeHtml(s.last_public_ip)})` : ''}</option>`)
        .join('');
      if (prev && sessions.some((s) => String(s.id) === prev)) el.selectSession.value = prev;
    }
    if (!el.sessionsTbody) return;
    el.sessionsTbody.innerHTML = sessions
      .map((s) => `
        <tr>
          <td><strong>${escapeHtml(s.name)}</strong></td>
          <td class="tabular-nums">${escapeHtml(s.method_type)}${s.proxy_url ? ` · ${escapeHtml(s.proxy_url)}` : ' · Direct'}</td>
          <td><span class="status-text ${s.connection_state === 'Connecté' ? 'status-ok' : s.connection_state?.includes('Erreur') ? 'status-err' : 'status-muted'}">${escapeHtml(s.connection_state || 'Prêt')}</span></td>
          <td class="num">${s.last_public_ip ? escapeHtml(s.last_public_ip) : 'Non vérifiée'}</td>
          <td class="num">${s.cookies_count ?? 0}</td>
          <td class="num">${s.accounts_count ?? 0}</td>
          <td>
            <div class="btn-group">
              <button class="btn-ghost" type="button" data-check-ip="${s.id}">Tester IP</button>
              ${sessions.length > 1 ? `<button class="btn-ghost" type="button" data-del-session="${s.id}">Supprimer</button>` : ''}
            </div>
          </td>
        </tr>
      `)
      .join('');

    el.sessionsTbody.querySelectorAll('[data-check-ip]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-check-ip');
        btn.disabled = true;
        try {
          const res = await api(`/api/sessions/${id}/check-ip`, { method: 'POST' });
          if (res.ip) showToast(`IP session : ${res.ip} (${res.latency_ms} ms)`);
          else showAlert('Échec vérification IP', res.error || 'Sortie réseau inaccessible', true);
          await refreshState();
        } catch (err) {
          showAlert('Erreur IP', err.message, true);
        } finally {
          btn.disabled = false;
        }
      });
    });

    el.sessionsTbody.querySelectorAll('[data-del-session]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/sessions/${btn.getAttribute('data-del-session')}`, { method: 'DELETE' });
          await refreshState();
        } catch (err) {
          showAlert('Suppression impossible', err.message, true);
        }
      });
    });
  }

  function renderProxies(proxies) {
    const isAdmin = currentUser?.role === 'admin';
    if (isAdmin && el.proxyPoolInput && document.activeElement !== el.proxyPoolInput && proxies.length && !el.proxyPoolInput.value.trim()) {
      el.proxyPoolInput.value = proxies.map((p) => p.url).join('\n');
    }
    if (!el.proxiesTbody) return;
    if (!proxies.length) {
      el.proxiesTbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Aucun proxy enregistré dans le pool.</td></tr>';
      return;
    }
    el.proxiesTbody.innerHTML = proxies
      .map((p) => {
        const cls =
          p.status === 'Disponible'
            ? 'status-ok'
            : p.status === 'Inaccessible'
              ? 'status-err'
              : p.status?.includes('Limite') || p.status?.includes('Partiel')
                ? 'status-warn'
                : 'status-muted';
        return `
          <tr>
            <td class="tabular-nums">${escapeHtml(p.label)}<div class="muted-meta">${escapeHtml(p.error || p.url)}</div></td>
            <td>${escapeHtml((p.protocol || '').toUpperCase())}</td>
            <td class="tabular-nums">${escapeHtml(p.last_public_ip || 'Non testée')}</td>
            <td class="num">${p.latency_ms != null ? `${p.latency_ms} ms` : '—'}</td>
            <td><span class="status-text ${cls}">${escapeHtml(p.status || 'Non testé')}</span></td>
            <td class="num">${p.accounts_created ?? 0}</td>
            <td>${isAdmin ? `<button class="btn-ghost" type="button" data-del-proxy="${p.id}">Retirer</button>` : '—'}</td>
          </tr>
        `;
      })
      .join('');

    if (isAdmin) {
      el.proxiesTbody.querySelectorAll('[data-del-proxy]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await api(`/api/proxies/${btn.getAttribute('data-del-proxy')}`, { method: 'DELETE' });
          if (el.proxyPoolInput) el.proxyPoolInput.value = '';
          await refreshState();
        });
      });
    }
  }

  function renderProxyDiscovery(discovery) {
    const active = Boolean(discovery?.discovering);
    if (el.btnDiscoverProxies) el.btnDiscoverProxies.disabled = active;
    if (el.btnStopDiscover) el.btnStopDiscover.hidden = !active;
    if (el.discoverStatusText) el.discoverStatusText.textContent = discovery?.status_text || 'Inactif';
    const cfg = discovery?.config;
    if (cfg && document.activeElement !== el.selectAutoRefresh && document.activeElement !== el.inputDiscoverTarget) {
      if (el.selectAutoRefresh) el.selectAutoRefresh.value = cfg.enabled ? String(cfg.interval_seconds || 300) : '0';
      if (el.inputDiscoverTarget) el.inputDiscoverTarget.value = String(cfg.target_alive || 5);
    }
  }

  function buildAccountFullText(a) {
    return [
      `Nom d'utilisateur : ${a.full_username || ''}`,
      `Mot de passe : ${a.password || ''}`,
      a.uuid ? `UUID : ${a.uuid}` : '',
      `Serveur : ${a.server_name || ''} (${a.server_city || ''})`,
      `CloudFront : ${a.server_address || ''}`,
      `SSH Host export : ${selectedExportHost}`,
      `Ports : ${a.port || ''}`,
      `Expiration : ${a.expires_at || ''}`,
      `IP utilisée : ${a.public_ip_used || 'n/d'}`,
      a.ssh_payload ? `Payload SSH : ${a.ssh_payload}` : '',
      a.vmess_ws_uri ? `VMESS WS (80) : ${a.vmess_ws_uri}` : '',
      a.vmess_wss_uri ? `VMESS WSS (443) : ${a.vmess_wss_uri}` : '',
      a.vless_ws_uri ? `VLESS WS (80) : ${a.vless_ws_uri}` : '',
      a.vless_wss_uri ? `VLESS WSS (443) : ${a.vless_wss_uri}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  function renderLatestAccount(a, durationSec) {
    if (!a || !el.latestAccountBox) return;
    el.latestAccountBox.hidden = false;
    el.latestResultTitle.textContent = `Compte prêt : ${a.full_username}${durationSec ? ` (${durationSec}s)` : ''}`;
    el.latestResultMeta.textContent = `${a.server_name || ''} · IP : ${a.public_ip_used || 'n/d'} · SSH Host : ${selectedExportHost}`;

    const rows = [
      ["Nom d'utilisateur", a.full_username],
      ['Mot de passe', a.password],
      a.uuid ? ['UUID V2Ray', a.uuid] : null,
      ['CloudFront', a.server_address],
      ['SSH Host export', selectedExportHost],
      ['Ports', a.port],
      ['Expiration', a.expires_at],
    ].filter(Boolean);

    el.latestResultKv.innerHTML = rows
      .map(([k, v]) => `<span class="kv-key">${escapeHtml(k)}</span><span class="kv-val">${escapeHtml(v)}</span>`)
      .join('');

    const fullText = buildAccountFullText(a);
    el.btnCopyLatestAll.onclick = () => copyText(fullText);

    const actions = [
      ['Copier Login:Pass', `${a.full_username}:${a.password}`],
      ['Copier MdP', a.password],
      a.uuid ? ['Copier UUID', a.uuid] : null,
      a.vless_wss_uri ? ['VLESS WSS', a.vless_wss_uri] : null,
      a.vmess_wss_uri ? ['VMESS WSS', a.vmess_wss_uri] : null,
    ].filter(Boolean);

    const hostQ = encodeURIComponent(selectedExportHost);
    el.latestResultActions.innerHTML =
      actions
        .map(([label, val]) => `<button class="btn-ghost" type="button" data-copy="${escapeHtml(val)}">${escapeHtml(label)}</button>`)
        .join('') +
      `<button class="btn btn-primary btn-sm" type="button" data-auth-dl="/api/accounts/${a.id}/export?format=npvs&sshhost=${hostQ}" data-filename="${escapeHtml(a.full_username || 'account')}.npvs">.npvs (${escapeHtml(selectedExportHost)})</button>` +
      `<button class="btn btn-secondary btn-sm" type="button" data-auth-dl="/api/accounts/${a.id}/export?format=dark&sshhost=${hostQ}" data-filename="${escapeHtml(a.full_username || 'account')}.dark">.dark (${escapeHtml(selectedExportHost)})</button>` +
      `<button class="btn btn-secondary btn-sm" type="button" data-vpn-acc-codes="${a.id}">Codes Mobile App</button>`;

    el.latestResultActions.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy') || ''));
    });
    el.latestResultActions.querySelectorAll('[data-vpn-acc-codes]').forEach((btn) => {
      btn.addEventListener('click', () => showAccountVpnCodes(btn.getAttribute('data-vpn-acc-codes')));
    });

    el.latestResultRaw.textContent = a.raw_response || fullText;
  }

  function populateYbSshSources(accounts) {
    const sel = el.ybSshSource;
    if (!sel) return;
    const prev = sel.value;
    const opts = ['<option value="">-- Saisie manuelle ou sélectionnez un compte SSH --</option>'];
    for (const a of accounts || []) {
      opts.push(
        `<option value="${a.id}">#${a.id} · ${escapeHtml(a.full_username)} @ ${escapeHtml(a.server_address)}</option>`
      );
    }
    sel.innerHTML = opts.join('');
    if (prev && (accounts || []).some((a) => String(a.id) === prev)) {
      sel.value = prev;
    }
  }

  function applySshAccountToGenerator(acc) {
    if (!acc || !el.ybProfileForm) return;
    const cloudfrontHost = acc.server_address || 'd16l6nb4do0zu4.cloudfront.net';
    const portMatch = String(acc.port || '80').match(/\d+/);
    const primaryPort = portMatch ? portMatch[0] : '80';
    if (el.ybSourceId) el.ybSourceId.value = String(acc.id || '');
    el.ybProfileForm.querySelector('[name="label"]').value = `${acc.full_username}_${acc.server_key || 'cf'}`;
    el.ybProfileForm.querySelector('[name="sshuser"]').value = acc.full_username || '';
    el.ybProfileForm.querySelector('[name="sshpass"]').value = acc.password || '';
    const chosenHost = el.ybHostInput?.value.trim() || selectedExportHost || 'm.batch.com';
    el.ybProfileForm.querySelector('[name="sshhost"]').value = chosenHost;
    el.ybProfileForm.querySelector('[name="front"]').value = chosenHost;
    el.ybProfileForm.querySelector('[name="distribution"]').value = cloudfrontHost;
    el.ybProfileForm.querySelector('[name="port"]').value = primaryPort;
    showToast(`Identifiants SSH & CloudFront (${cloudfrontHost}) injectés`);
  }

  function applyAppUdpServerDefaults(force = false) {
    const info = udpServerInfoCache || {
      host: window.location.hostname || 'localhost',
      resolvedIpv4: '',
      udpPort: 41234,
      zivpnPort: 5667,
      zivpnObfs: 'zivpn',
      portHopping: '6000-19999',
      defaultStartPort: 6000,
      defaultEndPort: 19999,
      defaultSenderCounter: 1,
      defaultReceiverCounter: 1,
      vpsConfigured: false,
      isCloudRunProxy: /\.run\.app$|^localhost$|^127\.0\.0\.1$/i.test(window.location.hostname || ''),
      settings: {},
    };
    const modeNow = el.hysVersion?.value || 'udp_custom';
    const defaultModePort = modeNow === 'zivpn' ? (info.zivpnPort || 5667) : (modeNow === 'v1' || modeNow === 'v2') ? 443 : (info.udpPort || 41234);
    const s = info.vpsSettings || info.settings || {};
    const vpsConfigured = Boolean(info.vpsConfigured || s.publicHost);
    const preferredHost = vpsConfigured
      ? (modeNow === 'udp_custom' && info.resolvedIpv4 ? info.resolvedIpv4 : info.host)
      : (info.isCloudRunProxy ? '' : info.host);

    if (el.hysHost && (force || !el.hysHost.value.trim() || (vpsConfigured && !el.hysHost.dataset.userEdited))) {
      el.hysHost.value = preferredHost;
    }
    if (el.hysPort && (force || !el.hysPort.dataset.userEdited)) {
      el.hysPort.value = String(defaultModePort);
    }
    if (el.hysStartPort && (force || !el.hysStartPort.value)) {
      el.hysStartPort.value = String(info.defaultStartPort || 6000);
    }
    if (el.hysEndPort && (force || !el.hysEndPort.value)) {
      el.hysEndPort.value = String(info.defaultEndPort || 19999);
    }
    if (el.hysSenderCounter && (force || !el.hysSenderCounter.value)) {
      el.hysSenderCounter.value = String(info.defaultSenderCounter || 1);
    }
    if (el.hysReceiverCounter && (force || !el.hysReceiverCounter.value)) {
      el.hysReceiverCounter.value = String(info.defaultReceiverCounter || 1);
    }
    if (el.hysMport && (force || !el.hysMport.value)) {
      el.hysMport.value = info.portHopping || `${info.defaultStartPort || 6000}-${info.defaultEndPort || 19999}`;
    }

    if (el.vpsPublicHost && !el.vpsPublicHost.matches(':focus') && !el.vpsPublicHost.dataset.userEdited) {
      el.vpsPublicHost.value = s.publicHost || (vpsConfigured ? info.host : '');
    }
    if (el.vpsUdpPort && !el.vpsUdpPort.matches(':focus') && !el.vpsUdpPort.dataset.userEdited) {
      el.vpsUdpPort.value = String(s.udpCustomPort || info.udpPort || 41234);
    }
    if (el.vpsZivpnPort && !el.vpsZivpnPort.matches(':focus') && !el.vpsZivpnPort.dataset.userEdited) {
      el.vpsZivpnPort.value = String(s.zivpnPort || info.zivpnPort || 5667);
    }
    if (el.vpsPortRange && !el.vpsPortRange.matches(':focus') && !el.vpsPortRange.dataset.userEdited) {
      el.vpsPortRange.value = String(s.portRange || info.portHopping || '6000-19999');
    }
    if (el.vpsZivpnObfs && !el.vpsZivpnObfs.matches(':focus') && !el.vpsZivpnObfs.dataset.userEdited) {
      el.vpsZivpnObfs.value = String(s.zivpnObfs || info.zivpnObfs || 'zivpn');
    }
    if (el.vpsCloudrunWarning) {
      el.vpsCloudrunWarning.hidden = !info.isCloudRunProxy || vpsConfigured;
    }
    const ipv4Note = info.resolvedIpv4 ? ` · IPv4 SocksIP : ${info.resolvedIpv4}` : '';
    if (el.udpStep1StatusTitle && el.udpStep1StatusDetail) {
      if (vpsConfigured) {
        el.udpStep1StatusTitle.textContent = `🟢 Étape 1 prête — Serveur UDP configuré : ${info.host}${ipv4Note}`;
        el.udpStep1StatusDetail.textContent = `ZIVPN UDP :${info.zivpnPort || 5667} · UDP Custom :${info.udpPort} · Plage par défaut : ${info.portHopping || '6000-19999'}. Vous pouvez définir vos ports et créer vos comptes ci-dessous.`;
      } else {
        el.udpStep1StatusTitle.textContent = info.isCloudRunProxy
          ? '⚠️ Étape 1 requise — Cette app (.run.app) ne reçoit pas d’UDP brut'
          : `🟢 Étape 1 — Serveur UDP détecté : ${info.host}`;
        el.udpStep1StatusDetail.textContent = info.isCloudRunProxy
          ? 'Google Cloud Run bloque l’UDP entrant (6000-19999). L’administrateur doit renseigner l’IPv4 publique d’un VPS Linux (Étape 1), ou saisissez directement l’IPv4 de votre VPS dans Server IP.'
          : `Port UDP Custom :${info.udpPort} · ZIVPN :${info.zivpnPort || 5667} · Plage ${info.portHopping || '6000-19999'}.`;
      }
    }
    if (el.hysAppServerInfo) {
      const originTag = vpsConfigured ? 'Étape 1 prête (VPS configuré)' : info.isCloudRunProxy ? 'Cloud Run HTTP uniquement — VPS IPv4 requis' : info.udpListening ? `Port UDP actif :${info.udpPort}` : `Port UDP :${info.udpPort}`;
      el.hysAppServerInfo.textContent = `Étape 1 — Serveur UDP : ${vpsConfigured ? info.host : (info.isCloudRunProxy ? 'Non configuré (VPS requis)' : info.host)} (${originTag})${ipv4Note} · UDP Custom :${info.udpPort} · ZIVPN :${info.zivpnPort || 5667} · Plage ${info.portHopping || '6000-19999'}`;
    }
  }

  function renderAccounts(accounts) {
    populateYbSshSources(accounts);
    if (!el.accountsEmpty || !el.accountsSummaryWrap || !el.accountsList) return;
    if (!accounts.length) {
      el.accountsEmpty.hidden = false;
      el.accountsSummaryWrap.hidden = true;
      el.accountsSummaryTbody.innerHTML = '';
      el.accountsList.innerHTML = '';
      return;
    }
    el.accountsEmpty.hidden = true;
    el.accountsSummaryWrap.hidden = false;
    const hostQ = encodeURIComponent(selectedExportHost);

    el.accountsSummaryTbody.innerHTML = accounts
      .map((a) => `
        <tr>
          <td class="num">#${a.id}</td>
          <td class="tabular-nums"><strong>${escapeHtml(a.full_username)}</strong></td>
          <td class="tabular-nums">${escapeHtml(a.password)}</td>
          <td>${escapeHtml(a.server_name || '')}${a.server_city ? ` · ${escapeHtml(a.server_city)}` : ''}</td>
          <td class="tabular-nums">${escapeHtml(a.port || '—')}</td>
          <td class="tabular-nums">${escapeHtml(a.expires_at || '—')}</td>
          <td class="tabular-nums">${escapeHtml(a.public_ip_used || 'n/d')}</td>
          <td>
            <div class="btn-group">
              <button class="btn-ghost" type="button" data-copy="${escapeHtml(buildAccountFullText(a))}">Copier</button>
              <button class="btn-ghost" type="button" data-auth-dl="/api/accounts/${a.id}/export?format=npvs&sshhost=${hostQ}" data-filename="${escapeHtml(a.full_username || 'account')}.npvs">.npvs</button>
              <button class="btn-ghost" type="button" data-auth-dl="/api/accounts/${a.id}/export?format=dark&sshhost=${hostQ}" data-filename="${escapeHtml(a.full_username || 'account')}.dark">.dark</button>
              <button class="btn-ghost" type="button" data-vpn-acc-codes="${a.id}">Codes App</button>
            </div>
          </td>
        </tr>
      `)
      .join('');

    el.accountsList.innerHTML = accounts
      .map((a) => {
        const vmessWss = a.vmess_wss_uri || a.vmess_uri || '';
        const vlessWss = a.vless_wss_uri || a.vless_uri || '';
        return `
        <article class="account-card">
          <div class="account-top">
            <div>
              <div class="account-title">${escapeHtml(a.full_username)}</div>
              <div class="account-meta">${escapeHtml(a.server_name)} · ${escapeHtml(a.server_city)}</div>
            </div>
            <div class="account-meta">${escapeHtml(fmtDateTime(a.created_at))}</div>
          </div>
          <div class="kv-list">
            <span class="kv-key">Utilisateur</span><span class="kv-val">${escapeHtml(a.full_username)}</span>
            <span class="kv-key">Mot de passe</span><span class="kv-val">${escapeHtml(a.password)}</span>
            ${a.uuid ? `<span class="kv-key">UUID</span><span class="kv-val">${escapeHtml(a.uuid)}</span>` : ''}
            <span class="kv-key">CloudFront</span><span class="kv-val">${escapeHtml(a.server_address)}</span>
            <span class="kv-key">SSH Host</span><span class="kv-val">${escapeHtml(selectedExportHost)}</span>
            <span class="kv-key">Expiration</span><span class="kv-val">${escapeHtml(a.expires_at)}</span>
          </div>
          <div class="account-actions">
            <button class="btn-ghost" type="button" data-copy="${escapeHtml(a.full_username + ':' + a.password)}">Login:Pass</button>
            ${vmessWss ? `<button class="btn-ghost" type="button" data-copy="${escapeHtml(vmessWss)}">VMESS</button>` : ''}
            ${vlessWss ? `<button class="btn-ghost" type="button" data-copy="${escapeHtml(vlessWss)}">VLESS</button>` : ''}
            <button class="btn-ghost" type="button" data-auth-dl="/api/accounts/${a.id}/export?format=npvs&sshhost=${hostQ}" data-filename="${escapeHtml(a.full_username || 'account')}.npvs">.npvs</button>
            <button class="btn-ghost" type="button" data-auth-dl="/api/accounts/${a.id}/export?format=dark&sshhost=${hostQ}" data-filename="${escapeHtml(a.full_username || 'account')}.dark">.dark</button>
            <button class="btn-ghost" type="button" data-vpn-acc-codes="${a.id}">Codes Mobile</button>
            <button class="btn-ghost" type="button" data-del-acc="${a.id}">Supprimer</button>
          </div>
        </article>
      `;
      })
      .join('');

    el.accountsSummaryTbody.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy') || ''));
    });
    el.accountsList.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy') || ''));
    });
    el.accountsSummaryTbody.querySelectorAll('[data-vpn-acc-codes]').forEach((btn) => {
      btn.addEventListener('click', () => showAccountVpnCodes(btn.getAttribute('data-vpn-acc-codes')));
    });
    el.accountsList.querySelectorAll('[data-vpn-acc-codes]').forEach((btn) => {
      btn.addEventListener('click', () => showAccountVpnCodes(btn.getAttribute('data-vpn-acc-codes')));
    });
    el.accountsList.querySelectorAll('[data-del-acc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/accounts/${btn.getAttribute('data-del-acc')}`, { method: 'DELETE' });
        await refreshState();
        scheduleFirestoreAdminBackup();
      });
    });
  }

  function renderOperations(operations) {
    if (!el.operationsTbody) return;
    if (!operations.length) {
      el.operationsTbody.innerHTML = '<tr><td colspan="8" class="empty-cell">Aucune opération exécutée.</td></tr>';
      return;
    }
    const latest = operations[0];
    if (latest && (latest.status === 'restricted' || latest.status === 'error')) {
      showAlert(
        latest.status === 'restricted' ? 'Restriction détectée' : 'Erreur d\'opération',
        latest.provider_notice || latest.error_message || latest.step,
        latest.status === 'error'
      );
    }
    el.operationsTbody.innerHTML = operations
      .map((op) => {
        const cls =
          op.status === 'success'
            ? 'status-ok'
            : op.status === 'running'
              ? 'status-muted'
              : op.status === 'restricted' || op.status === 'stopped'
                ? 'status-warn'
                : 'status-err';
        return `
          <tr>
            <td class="num">#${op.id}</td>
            <td>${escapeHtml(op.session_name || '—')}</td>
            <td>${escapeHtml(op.method_type || '—')}</td>
            <td>${escapeHtml(op.server_selected || '—')}</td>
            <td class="num">${op.latency_ms != null ? `${op.latency_ms} ms` : '—'}</td>
            <td><span class="status-text ${cls}">${escapeHtml(op.status)}</span></td>
            <td>${escapeHtml(op.step)}${op.error_message ? ` — ${escapeHtml(op.error_message)}` : ''}</td>
            <td class="tabular-nums">${escapeHtml(op.public_ip || '—')}</td>
          </tr>
        `;
      })
      .join('');
  }

  function appendLogLine(entry) {
    if (!el.logTerminal) return;
    const div = document.createElement('div');
    div.className = 'log-line';
    div.innerHTML =
      `<span class="log-time">[${escapeHtml(fmtTime(entry.created_at))}]</span> ` +
      `<span class="log-${escapeHtml(entry.level)}">[${escapeHtml(entry.level)}]</span> ` +
      `${escapeHtml(entry.message)}`;
    el.logTerminal.appendChild(div);
    el.logTerminal.scrollTop = el.logTerminal.scrollHeight;
  }

  function renderLogs(logs) {
    if (!el.logTerminal) return;
    el.logTerminal.innerHTML = '';
    logs.forEach(appendLogLine);
  }

  function renderTelegram(tg) {
    if (!tg || !el.tgConfigured) return;
    el.tgConfigured.textContent = tg.configured ? 'Configuré côté serveur (Secrets)' : 'Non configuré';
    el.tgMode.textContent = tg.mode || 'disabled';
    el.tgUsername.textContent = tg.botUsername ? `@${tg.botUsername}` : '—';
    el.tgWebhookUrl.textContent = tg.webhookUrl || '—';
    el.tgMsgCount.textContent = String(tg.messagesHandled ?? 0);
    el.tgLastError.textContent = tg.lastError || 'Actif sans erreur';
    if (el.btnTgWebhookOn) el.btnTgWebhookOn.disabled = !tg.configured;
    if (el.btnTgWebhookOff) el.btnTgWebhookOff.disabled = !tg.configured;
    if (el.tgSidebarStatus) {
      el.tgSidebarStatus.textContent = tg.configured ? `Telegram : @${tg.botUsername || 'Bot'} (${tg.mode})` : 'Telegram : inactif';
    }
  }

  async function refreshState() {
    if (!currentUser && !ybToken) return;
    const data = await api('/api/state');
    stateCache = data;
    if (data.quota) {
      quotaCache = data.quota;
    }
    if (Array.isArray(data.ssh_host_presets) && data.ssh_host_presets.length) {
      populateHostSelectors(data.ssh_host_presets);
    }

    if (el.envSummary) {
      if (currentUser?.role === 'public') {
        el.envSummary.textContent = 'Compte public · Isolation stricte';
      } else if (data.environment) {
        el.envSummary.textContent = `${data.environment.os} · ${data.environment.python_version}`;
      }
    }
    if (el.storageMode) {
      el.storageMode.textContent = data.storage_mode || 'Stockage local JSON';
    }

    if (data.method_configs) {
      if (el.cfgHttpProxy) el.cfgHttpProxy.value = data.method_configs.http_proxy || '';
      if (el.cfgHttpsProxy) el.cfgHttpsProxy.value = data.method_configs.https_proxy || '';
      if (el.cfgSocks5Proxy) el.cfgSocks5Proxy.value = data.method_configs.socks5_proxy || '';
      if (el.cfgResidentialProxy) el.cfgResidentialProxy.value = data.method_configs.residential_proxy || '';
      if (el.cfgMobileProxy) el.cfgMobileProxy.value = data.method_configs.mobile_4g_5g_proxy || '';
      if (el.cfgRotationProxy) el.cfgRotationProxy.value = data.method_configs.rotation_proxy || '';
      if (el.cfgRotationUrl) el.cfgRotationUrl.value = data.method_configs.rotation_trigger_url || '';
    }
    if (data.supabase) {
      if (el.supaUrl) el.supaUrl.value = data.supabase.url || '';
      if (el.supaEnabled) el.supaEnabled.value = data.supabase.enabled ? 'true' : 'false';
    }
    if (data.postgres && el.pgStatusTitle && el.pgStatusDetail) {
      const pg = data.postgres;
      if (pg.connected) {
        const syncTxt = pg.lastSyncAt ? `Dernière synchro : ${new Date(pg.lastSyncAt).toLocaleString()}` : 'Synchronisé au démarrage';
        el.pgStatusTitle.textContent = `✅ PostgreSQL Permanent actif (${pg.host || 'Supabase'})`;
        el.pgStatusDetail.textContent = `Base : ${pg.database || 'postgres'} · ${syncTxt}`;
      } else if (pg.configured) {
        el.pgStatusTitle.textContent = '⚠️ PostgreSQL configuré mais hors ligne';
        el.pgStatusDetail.textContent = pg.lastError || 'Repli actif sur JSON local.';
      } else {
        el.pgStatusTitle.textContent = 'PostgreSQL Permanent non configuré';
        el.pgStatusDetail.textContent = 'Définissez DATABASE_URL dans Railway Variables ou Secrets serveur.';
      }
    }

    renderRunner();
    if (data.telegram) renderTelegram(data.telegram);
    if (data.keepalive && el.kaStatusLine) {
      const ka = data.keepalive;
      const lastTxt = ka.lastPingAt ? ` (${new Date(ka.lastPingAt).toLocaleTimeString()})` : '';
      el.kaStatusLine.textContent = `Auto Keep-Alive (${ka.intervalSec || 240}s) : ${ka.lastPingStatus || 'Prêt'}${lastTxt}`;
      if (el.kaPingUrl) {
        el.kaPingUrl.textContent = ka.pingEndpoint || `${window.location.origin}/api/ping`;
      }
    }
    renderIpStudy(data.ip_study || {});
    renderServers(data.servers || []);
    renderProxies(data.proxies || []);
    renderProxyDiscovery(data.proxy_discovery || {});
    renderSessions(data.sessions || []);
    renderAccounts(data.accounts || []);
    renderVpnConnections(data.vpn_connections || []);
    if (data.supervision_overview) renderSupervision(data.supervision_overview);
    if (data.udp_server_info) {
      udpServerInfoCache = data.udp_server_info;
      applyAppUdpServerDefaults(false);
    }
    if (Array.isArray(data.hysteria_configs)) renderHysteriaConfigs(data.hysteria_configs);
    renderOperations(data.operations || []);
    renderLogs(data.logs || []);
    renderDashboardMetrics();

    const curAccCount = Array.isArray(data.accounts) ? data.accounts.length : 0;
    if (lastKnownAccountCount >= 0 && curAccCount > lastKnownAccountCount) {
      scheduleFirestoreAdminBackup();
    }
    lastKnownAccountCount = curAccCount;

    if (currentUser?.role !== 'public' && window.DanaelFirebase?.getStatus().signedIn) {
      window.DanaelFirebase.syncAccountsToFirestore(data.accounts || []).catch(() => {});
      void maybeAutoRestoreFromCloudBackup();
    }
  }

  // --- Actions & Forms ---
  async function startAutoCreate() {
    try {
      await api('/api/bot/auto-create', {
        method: 'POST',
        body: JSON.stringify({
          username: el.inputUsername.value.trim(),
          password: el.inputPassword.value.trim(),
          preferred_server: el.selectServer.value,
          sshhost: selectedExportHost,
        }),
      });
      el.alertBanner.hidden = true;
      showToast('Recherche automatique d\'IP/proxy et création démarrées...');
      await refreshState();
    } catch (err) {
      showAlert('Démarrage auto impossible', err.message, true);
    }
  }

  async function startBot() {
    const sessionId = Number(el.selectSession.value);
    if (!sessionId) {
      showAlert('Session requise', 'Sélectionnez ou créez une session réseau.', true);
      return;
    }
    try {
      await api('/api/bot/start', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          username: el.inputUsername.value.trim(),
          password: el.inputPassword.value.trim(),
          preferred_server: el.selectServer.value,
          sshhost: selectedExportHost,
        }),
      });
      el.alertBanner.hidden = true;
      await refreshState();
    } catch (err) {
      showAlert('Démarrage impossible', err.message, true);
    }
  }

  async function stopBot() {
    try {
      await api('/api/bot/stop', { method: 'POST' });
      await refreshState();
    } catch (err) {
      showAlert('Erreur arrêt', err.message, true);
    }
  }

  async function runIpStudy(withConfigs = false) {
    if (el.btnRunIpStudy) el.btnRunIpStudy.disabled = true;
    try {
      const payload = withConfigs
        ? {
            http_proxy: el.cfgHttpProxy.value.trim(),
            https_proxy: el.cfgHttpsProxy.value.trim(),
            socks5_proxy: el.cfgSocks5Proxy.value.trim(),
            residential_proxy: el.cfgResidentialProxy.value.trim(),
            mobile_4g_5g_proxy: el.cfgMobileProxy.value.trim(),
            rotation_proxy: el.cfgRotationProxy.value.trim(),
            rotation_trigger_url: el.cfgRotationUrl.value.trim(),
            extra_egress_proxies: [],
          }
        : undefined;
      const study = await api('/api/ip-study/run', {
        method: 'POST',
        body: payload ? JSON.stringify(payload) : undefined,
      });
      renderIpStudy(study);
      showToast('Comparatif IP terminé');
      await refreshState();
    } catch (err) {
      showAlert('Erreur étude IP', err.message, true);
    } finally {
      if (el.btnRunIpStudy) el.btnRunIpStudy.disabled = false;
    }
  }

  async function runServerBenchmark(quick = false) {
    if (el.btnTestServers) el.btnTestServers.disabled = true;
    if (el.btnQuickProbe) el.btnQuickProbe.disabled = true;
    try {
      const sessionId = Number(el.selectSession?.value) || '';
      const data = await api(`/api/servers/test?session_id=${sessionId}&quick=${quick}`);
      renderServers(data.servers || []);
      if (data.best_server) showToast(`Meilleur serveur : ${data.best_server.name} (${data.best_server.latency_ms} ms)`);
      await refreshState();
    } catch (err) {
      showAlert('Erreur test serveurs', err.message, true);
    } finally {
      if (el.btnTestServers) el.btnTestServers.disabled = false;
      if (el.btnQuickProbe) el.btnQuickProbe.disabled = false;
    }
  }

  el.btnAutoCreate?.addEventListener('click', startAutoCreate);
  el.btnStart?.addEventListener('click', startBot);
  el.btnStop?.addEventListener('click', stopBot);
  el.btnTopAction?.addEventListener('click', () => {
    if (stateCache.runner?.running) {
      void stopBot();
    } else {
      switchView('create');
      void startAutoCreate();
    }
  });
  el.btnTestServers?.addEventListener('click', () => runServerBenchmark(false));
  el.btnQuickProbe?.addEventListener('click', () => runServerBenchmark(true));
  el.btnRunIpStudy?.addEventListener('click', () => runIpStudy(false));
  el.ipMethodsForm?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void runIpStudy(true);
  });

  el.proxyPoolForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const res = await api('/api/proxies', {
        method: 'POST',
        body: JSON.stringify({ raw_text: el.proxyPoolInput.value, replace: true }),
      });
      showToast(`${res.count} proxy(s) enregistré(s)`);
      await refreshState();
    } catch (err) {
      showAlert('Erreur pool proxies', err.message, true);
    }
  });

  el.btnTestProxies?.addEventListener('click', async () => {
    el.btnTestProxies.disabled = true;
    try {
      const res = await api('/api/proxies/test', { method: 'POST' });
      showToast(`${res.operational}/${res.proxies.length} proxy(s) opérationnel(s)`);
      await refreshState();
    } catch (err) {
      showAlert('Erreur test pool', err.message, true);
    } finally {
      el.btnTestProxies.disabled = false;
    }
  });

  async function runCreateLoop(customCount) {
    const count = Math.max(1, Math.min(20, Number(customCount || el.batchCountInput?.value || 3)));
    try {
      await api('/api/bot/batch', {
        method: 'POST',
        body: JSON.stringify({
          count,
          preferred_server: el.selectServer?.value || 'auto',
          sshhost: selectedExportHost,
          username: el.inputUsername?.value.trim() || '',
          password: el.inputPassword?.value.trim() || '',
          delay_seconds: 2.0,
          auto_discover: true,
        }),
      });
      if (el.alertBanner) el.alertBanner.hidden = true;
      showToast(`Boucle de ${count} création(s) SSH démarrée`);
      await refreshState();
    } catch (err) {
      showAlert('Boucle multi-comptes impossible', err.message, true);
    }
  }

  el.btnRunCreateLoop?.addEventListener('click', () => {
    void runCreateLoop(el.batchCountInput?.value);
  });

  el.btnRunBatch?.addEventListener('click', () => {
    void runCreateLoop(el.batchCountInput?.value || 5);
  });

  el.btnClearProxies?.addEventListener('click', async () => {
    await api('/api/proxies', { method: 'DELETE' });
    if (el.proxyPoolInput) el.proxyPoolInput.value = '';
    showToast('Pool vidé');
    await refreshState();
  });

  el.btnDetectLocalIps?.addEventListener('click', async () => {
    try {
      const res = await api('/api/proxies/egress-ips', {
        method: 'POST',
        body: JSON.stringify({ include_interfaces: true, replace: false }),
      });
      showToast(`${res.added ?? 0} IP(s) locale(s) détectée(s) · Total pool : ${res.count ?? 0}`);
      if (el.proxyPoolInput) el.proxyPoolInput.value = '';
      await refreshState();
    } catch (err) {
      showAlert('Détection IPs locales', err.message, true);
    }
  });

  el.btnResetExpiredProxies?.addEventListener('click', async () => {
    try {
      const res = await api('/api/proxies/reset-expired', { method: 'POST' });
      showToast(`${res.freed ?? 0} proxy(s) expiré(s) (>4j) libéré(s)`);
      await refreshState();
    } catch (err) {
      showAlert('Libération proxys', err.message, true);
    }
  });

  el.btnDiscoverProxies?.addEventListener('click', async () => {
    try {
      const targetAlive = Math.max(1, Math.min(20, Number(el.inputDiscoverTarget.value) || 5));
      await api('/api/proxies/discover', {
        method: 'POST',
        body: JSON.stringify({ target_alive: targetAlive, max_candidates: 360, replace_dead: true }),
      });
      showToast('Scan de proxys démarré');
      await refreshState();
    } catch (err) {
      showAlert('Auto-découverte impossible', err.message, true);
    }
  });

  el.btnStopDiscover?.addEventListener('click', async () => {
    await api('/api/proxies/discover/stop', { method: 'POST' });
    await refreshState();
  });

  el.btnSaveAutoRefresh?.addEventListener('click', async () => {
    try {
      const interval = Number(el.selectAutoRefresh.value) || 0;
      const targetAlive = Math.max(1, Math.min(20, Number(el.inputDiscoverTarget.value) || 5));
      await api('/api/proxies/auto-refresh', {
        method: 'POST',
        body: JSON.stringify({
          enabled: interval > 0,
          interval_seconds: interval > 0 ? interval : 300,
          target_alive: targetAlive,
          max_candidates: 360,
        }),
      });
      showToast(interval > 0 ? `Auto-rafraîchissement activé (${interval}s)` : 'Auto-rafraîchissement désactivé');
      await refreshState();
    } catch (err) {
      showAlert('Erreur auto-refresh', err.message, true);
    }
  });

  el.sessionForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({
          name: el.sessName.value.trim(),
          method_type: el.sessMethod.value,
          proxy_url: el.sessProxy.value.trim(),
          rotation_url: el.sessRotation.value.trim(),
          local_address: el.sessLocalAddr.value.trim(),
          notes: el.sessNotes.value.trim(),
        }),
      });
      ev.target.reset();
      showToast('Session isolée créée');
      await refreshState();
    } catch (err) {
      showAlert('Erreur création session', err.message, true);
    }
  });

  el.supabaseForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/api/settings/supabase', {
        method: 'POST',
        body: JSON.stringify({
          url: el.supaUrl.value.trim(),
          key: el.supaKey.value.trim(),
          enabled: el.supaEnabled.value === 'true',
        }),
      });
      showToast('Configuration Supabase enregistrée');
      await refreshState();
    } catch (err) {
      showAlert('Erreur Supabase', err.message, true);
    }
  });

  el.btnPgSync?.addEventListener('click', async () => {
    try {
      const res = await api('/api/storage/postgres/sync', { method: 'POST' });
      showToast(res.ok ? 'Base PostgreSQL synchronisée' : 'Synchro terminée avec avertissement');
      await refreshState();
    } catch (err) {
      showAlert('Erreur PostgreSQL', err.message, true);
    }
  });

  el.pgConnectForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const databaseUrl = (el.pgConnUrl?.value || '').trim();
    if (!databaseUrl) {
      showAlert('URI requise', 'Collez votre URI PostgreSQL Supabase (postgresql://...).', true);
      return;
    }
    try {
      await api('/api/storage/postgres/connect', {
        method: 'POST',
        body: JSON.stringify({ databaseUrl }),
      });
      if (el.pgConnUrl) el.pgConnUrl.value = '';
      showToast('PostgreSQL Supabase connecté et synchronisé !');
      await refreshState();
      scheduleFirestoreAdminBackup();
    } catch (err) {
      showAlert('Erreur connexion PostgreSQL', err.message, true);
    }
  });

  el.btnCopyPingUrl?.addEventListener('click', async () => {
    const url = (el.kaPingUrl?.textContent || '').trim() || `${window.location.origin}/api/ping`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('URL Ping copiée');
    } catch {
      showToast(url);
    }
  });

  el.btnPingNow?.addEventListener('click', async () => {
    try {
      const res = await api('/api/keepalive/ping', { method: 'POST' });
      showToast(res.ok ? 'Ping public OK (200)' : `Statut : ${res.detail || res.statusCode}`);
      await refreshState();
    } catch (err) {
      showAlert('Erreur Keep-Alive', err.message, true);
    }
  });

  el.btnClearLogs?.addEventListener('click', () => {
    if (el.logTerminal) el.logTerminal.innerHTML = '';
  });

  // --- Telegram Webhook controls ---
  async function toggleTelegramWebhook(enabled) {
    try {
      const res = await api('/api/telegram/register-webhook', {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      });
      renderTelegram(res.status);
      showToast(enabled ? 'Webhook Telegram activé' : 'Bot basculé en Polling continu');
      await refreshState();
    } catch (err) {
      showAlert('Erreur Telegram', err.message, true);
    }
  }
  el.btnTgWebhookOn?.addEventListener('click', () => toggleTelegramWebhook(true));
  el.btnTgWebhookOff?.addEventListener('click', () => toggleTelegramWebhook(false));

  // --- Firebase Cloud Auth & Sync & Admin Backup/Restore ---
  function renderFirebaseUi(fbStatus) {
    if (!el.btnFbAuth) return;
    renderPersistenceAlert();
    if (currentUser?.role === 'public') {
      el.btnFbAuth.hidden = true;
      if (el.btnFbAuthSide) el.btnFbAuthSide.hidden = true;
      if (el.btnFbSync) el.btnFbSync.hidden = true;
      if (el.btnFbRestore) el.btnFbRestore.hidden = true;
      if (el.fbSyncCallout) el.fbSyncCallout.hidden = true;
      return;
    }
    if (!fbStatus?.configured) {
      if (el.fbSyncTitle) el.fbSyncTitle.textContent = 'Base Cloud Firestore non configurée';
      if (el.fbSyncDetail) el.fbSyncDetail.textContent = 'Stockage local actif.';
      el.btnFbAuth.hidden = true;
      if (el.btnFbAuthSide) el.btnFbAuthSide.hidden = true;
      if (el.btnFbSync) el.btnFbSync.hidden = true;
      if (el.btnFbRestore) el.btnFbRestore.hidden = true;
      return;
    }
    const isAdmin = currentUser?.role === 'admin';
    el.btnFbAuth.hidden = false;
    if (el.btnFbAuthSide) el.btnFbAuthSide.hidden = false;
    if (fbStatus.signedIn) {
      el.btnFbAuth.textContent = `Déconnecter (${fbStatus.user?.email || 'Cloud'})`;
      if (el.btnFbAuthSide) el.btnFbAuthSide.textContent = 'Déconnecter Cloud';
      if (el.btnFbSync) el.btnFbSync.hidden = false;
      if (el.btnFbRestore) el.btnFbRestore.hidden = !isAdmin;
      if (el.fbSyncTitle) el.fbSyncTitle.textContent = `Base Cloud Firestore connectée (${fbStatus.user?.email || fbStatus.user?.uid})`;
      if (el.fbSyncDetail) el.fbSyncDetail.textContent = 'Sauvegarde Cloud active : vos comptes, adjoints et configurations sont sauvegardés dans Firestore.';
    } else {
      el.btnFbAuth.textContent = 'Connexion Google Cloud';
      if (el.btnFbAuthSide) el.btnFbAuthSide.textContent = 'Connexion Cloud';
      if (el.btnFbSync) el.btnFbSync.hidden = true;
      if (el.btnFbRestore) el.btnFbRestore.hidden = true;
      if (el.fbSyncTitle) el.fbSyncTitle.textContent = 'Base Cloud Firestore prête (connexion requise)';
      if (el.fbSyncDetail) el.fbSyncDetail.textContent = 'Connectez-vous avec Google pour sauvegarder automatiquement adjoints, comptes et configs.';
    }
  }

  async function runAdminCloudBackup(silent = true) {
    if (currentUser?.role !== 'admin') return { saved: false, skipped: true };
    if (!window.DanaelFirebase?.getStatus().signedIn || !window.DanaelFirebase?.saveAdminBackupToFirestore) {
      return { saved: false, skipped: true };
    }
    try {
      const snap = await api('/api/storage/cloud-snapshot');
      if (!snap || !snap.ok) return { saved: false, skipped: true };
      const res = await window.DanaelFirebase.saveAdminBackupToFirestore(snap);
      if (!silent && res?.saved) {
        showToast('Sauvegarde complète enregistrée dans Cloud Firestore');
      }
      return res;
    } catch (err) {
      if (!silent) showAlert('Sauvegarde Cloud', err.message, true);
      return { saved: false, error: err.message };
    }
  }

  function scheduleFirestoreAdminBackup() {
    if (currentUser?.role !== 'admin') return;
    if (!window.DanaelFirebase?.getStatus().signedIn) return;
    if (adminBackupTimer) clearTimeout(adminBackupTimer);
    adminBackupTimer = setTimeout(() => {
      adminBackupTimer = null;
      void runAdminCloudBackup(true);
    }, 1500);
  }

  async function restoreAdminCloudBackup(manual = false) {
    if (currentUser?.role !== 'admin') return false;
    if (!window.DanaelFirebase?.getStatus().signedIn || !window.DanaelFirebase?.loadAdminBackupFromFirestore) {
      if (manual) showAlert('Cloud Firestore', 'Connectez-vous d’abord avec Google Cloud.', true);
      return false;
    }
    try {
      const remote = await window.DanaelFirebase.loadAdminBackupFromFirestore();
      if (!remote || (!remote.youngboy && !remote.store && !remote.supervision)) {
        if (manual) showToast('Aucune sauvegarde Cloud complète trouvée.');
        return false;
      }
      const res = await api('/api/storage/cloud-restore', {
        method: 'POST',
        body: JSON.stringify({ snapshot: remote, mode: 'merge' }),
      });
      await Promise.all([
        loadYbUsers().catch(() => {}),
        loadPublicSettings().catch(() => {}),
        loadYbPublicUsers().catch(() => {}),
        loadYbProfiles().catch(() => {}),
        loadYbHistory().catch(() => {}),
        refreshState().catch(() => {}),
      ]);
      const st = res.restored || res.stats || {};
      const msg = `Restauré depuis Cloud Firestore : ${st.users || 0} adjoint(s), ${st.accounts || 0} compte(s), ${st.profiles || 0} config(s), ${st.hysteria || 0} UDP/ZIVPN.`;
      showToast(msg);
      return true;
    } catch (err) {
      if (manual) showAlert('Restauration Cloud', err.message, true);
      return false;
    }
  }

  async function maybeAutoRestoreFromCloudBackup() {
    if (autoCloudRestoreChecked) return;
    if (currentUser?.role !== 'admin') return;
    if (!window.DanaelFirebase?.getStatus().signedIn) return;
    autoCloudRestoreChecked = true;
    const isEmpty =
      ybUsersCache.length === 0 &&
      (stateCache.accounts || []).length === 0 &&
      (hysteriaConfigsCache || []).length === 0 &&
      (ybProfilesCache || []).length === 0;
    if (isEmpty) {
      await restoreAdminCloudBackup(false);
    } else {
      scheduleFirestoreAdminBackup();
    }
  }

  async function handleFbAuthClick() {
    if (!window.DanaelFirebase) return;
    const st = window.DanaelFirebase.getStatus();
    try {
      if (st.signedIn) {
        await window.DanaelFirebase.signOut();
        showToast('Déconnecté de Cloud Firestore');
      } else {
        await window.DanaelFirebase.signInWithGoogle();
        showToast('Connecté à Cloud Firestore');
        if (currentUser?.role === 'admin') {
          await maybeAutoRestoreFromCloudBackup();
        }
        await runFullFirestoreSync();
      }
    } catch (err) {
      showAlert('Authentification Cloud', err.message, true);
    }
  }

  async function runFullFirestoreSync() {
    if (!window.DanaelFirebase?.getStatus().signedIn) return;
    try {
      const r1 = await window.DanaelFirebase.syncAccountsToFirestore(stateCache.accounts || []);
      let r2 = { synced: 0 };
      if (ybToken || currentUser) {
        const profiles = await ybApi('/profiles').catch(() => []);
        r2 = await window.DanaelFirebase.syncYoungBoyProfilesToFirestore(profiles);
      }
      if (currentUser?.role === 'admin') {
        await runAdminCloudBackup(true);
      }
      showToast(`Firestore synchronisé (${r1.synced} compte(s), ${r2.synced} config(s))`);
    } catch (err) {
      showAlert('Synchronisation Firestore', err.message, true);
    }
  }

  el.btnFbAuth?.addEventListener('click', handleFbAuthClick);
  el.btnFbAuthSide?.addEventListener('click', handleFbAuthClick);
  el.btnDashGoCloud?.addEventListener('click', handleFbAuthClick);
  el.btnDashGoPg?.addEventListener('click', () => {
    switchView('proxies');
    setTimeout(() => el.pgAdminPanel?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  });
  el.btnFbSync?.addEventListener('click', runFullFirestoreSync);
  el.btnFbRestore?.addEventListener('click', () => {
    void restoreAdminCloudBackup(true);
  });
  window.DanaelFirebase?.onChange((st) => {
    renderFirebaseUi(st);
    if (st.signedIn && stateCache.accounts?.length) {
      window.DanaelFirebase.syncAccountsToFirestore(stateCache.accounts).catch(() => {});
    }
    if (st.signedIn && currentUser?.role === 'admin') {
      void maybeAutoRestoreFromCloudBackup();
    }
  });

  // --- YoungBoy API & Roles ---
  async function ybApi(subpath, method = 'GET', body = undefined) {
    const headers = { 'Content-Type': 'application/json' };
    if (ybToken) headers.Authorization = `Bearer ${ybToken}`;
    const resp = await fetch(`/api/yb${subpath}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const d = resp.headers.get('content-type')?.includes('json') ? await resp.json().catch(() => ({})) : null;
    if (!resp.ok) throw new Error(d?.error || d?.detail || `Erreur HTTP ${resp.status}`);
    return d;
  }

  async function refreshYoungBoy() {
    try {
      const st = await ybApi('/status');
      if (Array.isArray(st.sshHostPresets) && st.sshHostPresets.length) {
        populateHostSelectors(st.sshHostPresets);
      }
      if (!st.initialized) {
        applyAuthLockState(false);
        if (el.ybAccessSub) {
          el.ybAccessSub.textContent = "Définissez votre identifiant et mot de passe Administrateur pour activer l'application.";
        }
        el.ybSetupBox.hidden = false;
        el.ybLoginBox.hidden = true;
        return;
      }
      if (st.locked && !ybToken) {
        applyAuthLockState(false);
        if (el.ybAccessSub) {
          el.ybAccessSub.textContent = 'Connectez-vous (Admin, Adjoint ou Utilisateur Telegram /web) pour accéder à votre espace.';
        }
        el.ybSetupBox.hidden = true;
        el.ybLoginBox.hidden = false;
        return;
      }
      const me = await ybApi('/me');
      quotaCache = me.quota || null;
      el.ybSetupBox.hidden = true;
      el.ybLoginBox.hidden = true;
      applyAuthLockState(true, me);
      switchView(activeView);

      if (el.ybRoleTitle && el.ybRoleDesc && el.roleSpaceHeadline) {
        const q = me.quota;
        if (me.role === 'admin') {
          el.ybRoleTitle.textContent = 'Votre Espace Administrateur';
          el.roleSpaceHeadline.textContent = `Contrôle global (${me.username})`;
          el.ybRoleDesc.textContent =
            'Accès complet : gestion des adjoints, quotas individuels, limites publiques Telegram, audit et toutes les configurations (.npvs / .dark).';
        } else if (me.role === 'adjoint') {
          el.ybRoleTitle.textContent = 'Votre Espace Adjoint';
          el.roleSpaceHeadline.textContent = `Espace isolé (${me.username})`;
          el.ybRoleDesc.textContent = q
            ? `Quota du jour : ${q.dailyUsed}/${q.dailyLimit} · Actifs : ${q.activeUsed}/${q.maxActive} · Expiration auto : ${q.retentionDays} jours.`
            : 'Gérez vos propres comptes SSH, vos exports .npvs / .dark et votre historique personnel en toute sécurité.';
        } else {
          el.ybRoleTitle.textContent = 'Votre Espace Personnel';
          el.roleSpaceHeadline.textContent = `Accès Public (${me.username})`;
          el.ybRoleDesc.textContent = q
            ? `Quota du jour : ${q.dailyUsed}/${q.dailyLimit} · Actifs : ${q.activeUsed}/${q.maxActive} · Conservation : ${q.retentionDays} jours.`
            : 'Créez et exportez vos propres configurations .npvs / .dark dans votre espace privé.';
        }
      }

      if (me.role === 'admin') {
        await Promise.all([
          loadYbUsers().catch(() => {}),
          loadPublicSettings().catch(() => {}),
          loadRuntimeEnv().catch(() => {}),
          loadYbPublicUsers().catch(() => {}),
          loadYbAuditLogs().catch(() => {}),
          loadGithubBuildStatus().catch(() => {}),
          loadVlessWsPanel().catch(() => {}),
        ]);
      }
      await loadYbProfiles().catch(() => {});
      await loadMobileCatalog().catch(() => {});
      await loadWrgPanel().catch(() => {});
      await loadYbHistory().catch(() => {});
      await refreshState().catch((err) => showAlert('Erreur chargement', err.message, true));
      if (me.role !== 'public') {
        connectSupervisionStream();
      }
      connectLogsWebSocket();
    } catch {
      ybToken = '';
      applyAuthLockState(false);
      if (el.ybAccessSub) el.ybAccessSub.textContent = 'Session expirée — veuillez vous reconnecter.';
      el.ybSetupBox.hidden = true;
      el.ybLoginBox.hidden = false;
    }
  }

  async function loadPublicSettings() {
    if (currentUser?.role !== 'admin' || !el.publicSettingsForm) return;
    const s = await ybApi('/public-settings');
    if (el.pubBotEnabled) el.pubBotEnabled.value = s.publicBotEnabled ? 'true' : 'false';
    if (el.pubWebEnabled) el.pubWebEnabled.value = s.publicWebEnabled ? 'true' : 'false';
    if (el.pubDailyLimit) el.pubDailyLimit.value = String(s.dailyLimit ?? 2);
    if (el.pubMaxActive) el.pubMaxActive.value = String(s.maxActiveAccounts ?? 3);
    if (el.pubCooldown) el.pubCooldown.value = String(s.cooldownSeconds ?? 45);
    if (el.pubSpamLimit) el.pubSpamLimit.value = String(s.spamMaxMsgsPer15s ?? 8);
  }

  async function loadRuntimeEnv() {
    if (currentUser?.role !== 'admin' || !el.runtimeEnvFields) return;
    const data = await api('/api/admin/runtime-env');
    runtimeEnvCache = data;
    renderRuntimeEnv(data);
  }

  function renderRuntimeEnv(data) {
    if (el.runtimeSecretsGrid) {
      const secrets = Array.isArray(data?.secrets) ? data.secrets : [];
      el.runtimeSecretsGrid.innerHTML = secrets
        .map(
          (s) => `
          <div class="account-card" style="padding:11px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong style="font-size:0.9rem;">${escapeHtml(s.key)}</strong>
              <span class="status-text ${s.configured ? 'status-ok' : 'status-err'}">${s.configured ? 'Configuré' : 'Absent'}</span>
            </div>
            <div class="muted-meta" style="margin-top:4px;">${escapeHtml(s.maskedPreview)} · Source: ${escapeHtml(s.source)}</div>
            <div class="muted-meta" style="font-size:0.78rem;margin-top:2px;">${escapeHtml(s.description)}</div>
          </div>`
        )
        .join('');
    }
    if (el.runtimeEnvFields) {
      const fields = Array.isArray(data?.fields) ? data.fields : [];
      el.runtimeEnvFields.innerHTML = fields
        .map((f) => {
          const id = `rt-env-${f.key}`;
          let inputHtml = '';
          if (f.type === 'select' || f.type === 'boolean') {
            const opts = Array.isArray(f.options) ? f.options : ['true', 'false'];
            inputHtml = `<select id="${escapeHtml(id)}" data-runtime-key="${escapeHtml(f.key)}">${opts
              .map(
                (o) =>
                  `<option value="${escapeHtml(o)}"${String(f.value) === String(o) ? ' selected' : ''}>${escapeHtml(o)}</option>`
              )
              .join('')}</select>`;
          } else {
            const inputType = f.type === 'number' ? 'number' : 'text';
            inputHtml = `<input id="${escapeHtml(id)}" type="${inputType}" data-runtime-key="${escapeHtml(f.key)}" value="${escapeHtml(f.value || '')}" placeholder="${escapeHtml(f.placeholder || '')}" />`;
          }
          return `
            <div class="field">
              <label for="${escapeHtml(id)}">${escapeHtml(f.label)}</label>
              ${inputHtml}
              <span class="muted-meta" style="font-size:0.76rem;">${escapeHtml(f.description)}</span>
            </div>`;
        })
        .join('');
    }
  }

  async function loadMobileCatalog() {
    if (!el.mobileCatalogTbody) return;
    const data = await api('/api/mobile/catalog');
    mobileCatalogCache = data;
    renderMobileCatalog();
  }

  function renderMobileCatalog() {
    const data = mobileCatalogCache;
    if (!data || !el.mobileCatalogTbody) return;
    const servers = Array.isArray(data.servers) ? data.servers : [];
    const tweaks = Array.isArray(data.tweaks) ? data.tweaks : [];
    const filter = String(el.mobileCatalogProtoFilter?.value || 'ALL').toUpperCase();

    if (el.mobileCatalogMeta) {
      const camCount = tweaks.filter((t) => t.isCameroon).length;
      const wrgCount = servers.filter((s) => s.protocolLabel === 'WRG').length;
      el.mobileCatalogMeta.textContent = `Version ${data.version || '4.2.7'} · ${servers.length} serveurs (OVPN/SSH/SlowDNS/UDP/V2Ray/WRG:${wrgCount}) · ${tweaks.length} tweaks dont ${camCount} Cameroun`;
    }

    if (el.mobileTweakSelect && el.mobileTweakSelect.options.length <= 1) {
      const cmTweaks = tweaks.filter((t) => t.isCameroon);
      const otherTweaks = tweaks.filter((t) => !t.isCameroon).slice(0, 60);
      const opts = ['<option value="-1">Direct (sans tweak HTTP)</option>'];
      if (cmTweaks.length) {
        opts.push('<optgroup label="🇨🇲 Cameroun (Orange / MTN / Camtel)">');
        for (const t of cmTweaks) {
          const sel = /orange wrg/i.test(t.name) ? ' selected' : '';
          opts.push(`<option value="${t.index}"${sel}>${escapeHtml(t.name)} (Mode ${t.mode})</option>`);
        }
        opts.push('</optgroup>');
      }
      if (otherTweaks.length) {
        opts.push('<optgroup label="Autres réseaux">');
        for (const t of otherTweaks) {
          opts.push(`<option value="${t.index}">${escapeHtml(t.name)} (Mode ${t.mode})</option>`);
        }
        opts.push('</optgroup>');
      }
      el.mobileTweakSelect.innerHTML = opts.join('');
    }

    if (el.mobileServerSelect && el.mobileServerSelect.options.length === 0) {
      el.mobileServerSelect.innerHTML = servers
        .map((s) => `<option value="${s.index}">${escapeHtml(s.name)} [${escapeHtml(s.protocolLabel)}] (${escapeHtml(s.hosts[0] || s.slowDnsNs || '—')})</option>`)
        .join('');
      const wrgIdx = servers.findIndex((s) => s.protocolLabel === 'WRG');
      const masterIdx = servers.findIndex((s) => /MASTER SERVER - 1/i.test(s.name));
      if (wrgIdx >= 0) el.mobileServerSelect.value = String(wrgIdx);
      else if (masterIdx >= 0) el.mobileServerSelect.value = String(masterIdx);
    }

    const filtered = filter === 'ALL' ? servers : servers.filter((s) => s.protocolLabel === filter);
    if (!filtered.length) {
      el.mobileCatalogTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucun serveur pour ce protocole.</td></tr>';
      return;
    }

    el.mobileCatalogTbody.innerHTML = filtered
      .map((s) => {
        const hostTxt = s.hosts.length ? s.hosts.slice(0, 2).join('; ') + (s.hosts.length > 2 ? ` (+${s.hosts.length - 2})` : '') : (s.slowDnsNs || '—');
        const portsTxt = s.hasWrg
          ? `WS:${s.wrg?.endpointPort || 80} (${s.wrg?.wsPath || '/wg'})`
          : `TCP:${s.tcpPort} SSL:${s.sslPort} DB:${s.dropBearPort}`;
        const detailTxt = s.hasWrg
          ? `WRG Host:${s.wrg?.hostHeader || ''} · Tunnel ${s.wrg?.address || ''}`
          : s.hasOvpnCert
            ? `OVPN TCP + Cert${s.cloudFrontDns ? ' · CloudFront' : ''}`
            : s.hasSlowDns
              ? `DNSTT NS: ${s.slowDnsNs}`
              : s.hasUdp
                ? `UDP ${s.udpOpenPort || 'custom'} (obfs:${s.udpObfs || 'none'})`
                : s.hasV2ray
                  ? `V2Ray path:${s.v2rayPath || '/'} `
                  : 'SSH Direct / WS';
        return `
          <tr>
            <td><strong>${escapeHtml(s.name)}</strong><div class="muted-meta">${escapeHtml(s.info)}</div></td>
            <td><span class="badge-role">${escapeHtml(s.protocolLabel)}</span></td>
            <td class="tabular-nums">${escapeHtml(hostTxt)}</td>
            <td class="tabular-nums">${escapeHtml(portsTxt)}</td>
            <td>${escapeHtml(detailTxt)}</td>
            <td><button type="button" class="btn btn-secondary btn-sm" data-test-srv-idx="${s.index}">Tester</button></td>
          </tr>`;
      })
      .join('');

    el.mobileCatalogTbody.querySelectorAll('[data-test-srv-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-test-srv-idx'));
        const twIdx = Number(el.mobileTweakSelect?.value ?? -1);
        await runMobileCatalogProbe(idx, twIdx);
      });
    });
  }

  async function runMobileCatalogProbe(serverIndex, tweakIndex) {
    if (!el.mobileTestResult || !el.mobileTestTitle || !el.mobileTestDetail) return;
    el.mobileTestResult.hidden = false;
    el.mobileTestTitle.textContent = 'Test réseau en cours...';
    el.mobileTestDetail.textContent = 'Sonde TCP/TLS/WS-Split réelle vers le serveur sélectionné...';
    try {
      const res = await api('/api/mobile/test-server', {
        method: 'POST',
        body: JSON.stringify({ serverIndex, tweakIndex }),
      });
      el.mobileTestTitle.textContent = res.ok
        ? `✅ Joignable (${res.protocol}) · ${res.latencyMs ?? '—'} ms`
        : res.tcpReachable
          ? `🟡 TCP/Edge actif (${res.protocol}) · ${res.latencyMs ?? '—'} ms`
          : `⚠️ Échec (${res.protocol})`;
      el.mobileTestDetail.textContent = `${res.host}:${res.port} — ${res.statusBanner || res.details || ''}`;
    } catch (err) {
      el.mobileTestTitle.textContent = 'Erreur test serveur';
      el.mobileTestDetail.textContent = err.message;
    }
  }

  async function loadWrgPanel() {
    if (!el.wrgRelaysTbody) return;
    const data = await api('/api/vpn/wrg');
    wrgCache = data;
    renderWrgPanel();
  }

  function renderWrgPanel() {
    const data = wrgCache;
    if (!data || !el.wrgRelaysTbody) return;
    const b = data.bundle || {};
    const relays = Array.isArray(data.relays) ? data.relays : [];

    if (el.wrgMetaSummary) {
      el.wrgMetaSummary.textContent = `Profil "${b.name || 'kill'}" · ${relays.length} relais WRG · Modes: ${(b.modes || ['WRG']).join(', ')}`;
    }
    if (el.wrgAccountTitle && el.wrgAccountDetail) {
      const activeTxt = b.peerActive ? 'Actif' : 'Inactif';
      el.wrgAccountTitle.textContent = `Orange WRG · Peer "${b.name || 'kill'}" (${activeTxt})`;
      const quotaTxt = b.unlimited || b.transferUnlimited
        ? 'Illimité'
        : `Utilisé ${formatBytes(b.usedBytes || 0)} / ${formatBytes(b.allocatedBytes || 0)} · Restant ${formatBytes(b.remainingBytes || 0)}`;
      el.wrgAccountDetail.textContent = `Quota: ${quotaTxt} · Endpoint principal: ${b.wg?.endpointHost || '—'}:${b.wg?.endpointPort || 80}${b.wg?.wsPath || '/wg'} (Host: ${b.wg?.hostHeader || '—'})`;
    }

    if (!relays.length) {
      el.wrgRelaysTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucun relais WRG configuré.</td></tr>';
      return;
    }

    el.wrgRelaysTbody.innerHTML = relays
      .map(
        (r) => `
        <tr>
          <td class="tabular-nums">#${escapeHtml(r.relayId)}</td>
          <td>
            <strong>${escapeHtml(r.flag)} ${escapeHtml(r.displayName)}</strong>
            <div class="muted-meta">${escapeHtml(r.label)} (${escapeHtml(r.country)})</div>
          </td>
          <td class="tabular-nums">
            <div>${escapeHtml(r.address)}</div>
            <div class="muted-meta">DNS: ${escapeHtml(r.dns)}</div>
          </td>
          <td class="tabular-nums">${escapeHtml(r.endpointHost)}:${escapeHtml(r.endpointPort)}${escapeHtml(r.wsPath)}</td>
          <td class="tabular-nums">${escapeHtml(r.hostHeader)}</td>
          <td>
            <div class="btn-group">
              <button type="button" class="btn-ghost" data-wrg-probe="${r.relayId}">Tester WS</button>
              <button type="button" class="btn-ghost" data-wrg-uri="${r.relayId}">URI wrg://</button>
              <button type="button" class="btn-ghost" data-auth-dl="/api/vpn/wrg/export/${r.relayId}?format=conf" data-filename="orange-wrg-${escapeHtml(r.label)}.conf">.conf</button>
              <button type="button" class="btn-ghost" data-auth-dl="/api/vpn/wrg/export/${r.relayId}?format=json" data-filename="orange-wrg-${escapeHtml(r.label)}.json">JSON</button>
            </div>
          </td>
        </tr>`
      )
      .join('');

    el.wrgRelaysTbody.querySelectorAll('[data-wrg-probe]').forEach((btn) => {
      btn.addEventListener('click', () => void runWrgProbe(Number(btn.getAttribute('data-wrg-probe'))));
    });
    el.wrgRelaysTbody.querySelectorAll('[data-wrg-uri]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const rid = Number(btn.getAttribute('data-wrg-uri'));
        const relay = relays.find((x) => Number(x.relayId) === rid);
        if (!relay?.wrgUri) return;
        await navigator.clipboard.writeText(relay.wrgUri).catch(() => {});
        showToast(`URI wrg:// copiée (${relay.displayName})`);
      });
    });
  }

  async function runWrgProbe(relayId = null) {
    if (!el.wrgProbeBanner || !el.wrgProbeTitle || !el.wrgProbeDetail) return;
    el.wrgProbeBanner.hidden = false;
    el.wrgProbeTitle.textContent = relayId ? `Test WebSocket WRG #${relayId}...` : 'Test des 5 relais WRG en cours...';
    el.wrgProbeDetail.textContent = 'Envoi requête HTTP/1.1 Upgrade WebSocket (/wg)...';
    try {
      const res = await api('/api/vpn/wrg/probe', {
        method: 'POST',
        body: JSON.stringify(relayId ? { relayId } : {}),
      });
      const list = Array.isArray(res.results) ? res.results : [];
      const tcpOk = list.filter((r) => r.tcpReachable).length;
      const ws101 = list.filter((r) => r.ok).length;
      el.wrgProbeTitle.textContent = `${ws101}/${list.length} Upgrade 101 · ${tcpOk}/${list.length} Endpoint TCP joignable`;
      el.wrgProbeDetail.innerHTML = list
        .map(
          (r) =>
            `${escapeHtml(r.flag)} ${escapeHtml(r.displayName)} (${escapeHtml(r.hostHeader)}) : ${
              r.ok ? '✅ 101 WS' : r.tcpReachable ? '🟡 TCP/Edge OK' : '⚠️ Hors ligne'
            } · ${r.latencyMs ?? '—'} ms · ${escapeHtml(r.statusBanner || r.details || '')}`
        )
        .join('<br/>');
    } catch (err) {
      el.wrgProbeTitle.textContent = 'Erreur sonde WRG';
      el.wrgProbeDetail.textContent = err.message;
    }
  }

  async function loadYbUsers() {
    ybUsersCache = await ybApi('/users');
    renderDashboardMetrics();
    if (!el.ybUsersList) return;
    if (!ybUsersCache.length) {
      el.ybUsersList.innerHTML = '<div class="muted-meta">Aucun adjoint créé pour le moment.</div>';
      return;
    }
    el.ybUsersList.innerHTML = ybUsersCache
      .map(
        (u) => `
        <div class="account-card" style="padding: 13px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <strong>${escapeHtml(u.username)}</strong>
              <span class="badge-role">#${u.id} · ${u.creationsToday ?? 0}/${u.maxDailyCreations ?? 20} ajd (${u.totalCreations ?? 0} tot.)</span>
            </div>
            <span class="status-text ${u.active ? 'status-ok' : 'status-err'}">${u.active ? 'Actif' : 'Suspendu'}</span>
          </div>
          <div class="inline-edit-grid">
            <div class="inline-field">
              <label>Quota / jour</label>
              <input class="inline-num-input" type="number" min="0" max="5000" data-adj-daily="${u.id}" value="${u.maxDailyCreations ?? 20}" />
            </div>
            <div class="inline-field">
              <label>Max actifs</label>
              <input class="inline-num-input" type="number" min="1" max="5000" data-adj-max="${u.id}" value="${u.maxActiveConfigs ?? 50}" />
            </div>
            <div class="inline-field">
              <label>Chat ID TG</label>
              <input class="inline-text-input" type="text" data-adj-tg="${u.id}" value="${escapeHtml(u.telegramChatId || '')}" placeholder="Optionnel" />
            </div>
          </div>
          <div class="btn-group">
            <button class="btn btn-secondary btn-sm" type="button" data-adj-save="${u.id}">Sauver quotas/TG</button>
            <button class="btn-ghost" type="button" data-yb-toggle="${u.id}" data-yb-next="${u.active ? '0' : '1'}">${u.active ? 'Suspendre' : 'Réactiver'}</button>
            <button class="btn-ghost" type="button" data-yb-del-user="${u.id}">Supprimer</button>
          </div>
        </div>`
      )
      .join('');

    el.ybUsersList.querySelectorAll('[data-adj-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-adj-save');
        const dailyEl = el.ybUsersList.querySelector(`[data-adj-daily="${id}"]`);
        const maxEl = el.ybUsersList.querySelector(`[data-adj-max="${id}"]`);
        const tgEl = el.ybUsersList.querySelector(`[data-adj-tg="${id}"]`);
        try {
          await ybApi(`/users/${id}`, 'PATCH', {
            maxDailyCreations: Number(dailyEl?.value ?? 20),
            maxActiveConfigs: Number(maxEl?.value ?? 50),
            telegramChatId: tgEl ? tgEl.value.trim() : '',
          });
          showToast('Quotas et Chat ID enregistrés');
          await loadYbUsers();
          await loadYbAuditLogs().catch(() => {});
          scheduleFirestoreAdminBackup();
        } catch (err) {
          showAlert('Modification adjoint', err.message, true);
        }
      });
    });

    el.ybUsersList.querySelectorAll('[data-yb-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-yb-toggle');
        const active = btn.getAttribute('data-yb-next') === '1';
        try {
          await ybApi(`/users/${id}`, 'PATCH', { active });
          showToast(active ? 'Adjoint réactivé' : 'Adjoint suspendu');
          await loadYbUsers();
          await loadYbAuditLogs().catch(() => {});
          scheduleFirestoreAdminBackup();
        } catch (err) {
          showAlert('Statut adjoint', err.message, true);
        }
      });
    });

    el.ybUsersList.querySelectorAll('[data-yb-del-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.getAttribute('data-confirm') !== '1') {
          btn.setAttribute('data-confirm', '1');
          btn.textContent = 'Confirmer ?';
          setTimeout(() => {
            if (btn.isConnected) {
              btn.setAttribute('data-confirm', '0');
              btn.textContent = 'Supprimer';
            }
          }, 3000);
          return;
        }
        try {
          await ybApi(`/users/${btn.getAttribute('data-yb-del-user')}`, 'DELETE');
          showToast('Adjoint supprimé');
          await loadYbUsers();
          await loadYbProfiles();
          await loadYbAuditLogs().catch(() => {});
          scheduleFirestoreAdminBackup();
        } catch (err) {
          showAlert('Suppression adjoint', err.message, true);
        }
      });
    });
  }

  async function loadYbPublicUsers() {
    if (currentUser?.role !== 'admin') return;
    ybPublicUsersCache = await ybApi('/public-users');
    renderDashboardMetrics();
    if (!el.ybPublicUsersTbody) return;
    if (!ybPublicUsersCache.length) {
      el.ybPublicUsersTbody.innerHTML =
        '<tr><td colspan="7" class="empty-cell">Aucun utilisateur public enregistré pour le moment.</td></tr>';
      return;
    }
    el.ybPublicUsersTbody.innerHTML = ybPublicUsersCache
      .map((p) => {
        const tgName = [p.firstName, p.username ? `@${p.username}` : ''].filter(Boolean).join(' · ') || 'Utilisateur Telegram';
        const webNote = p.webUsername ? `<div class="muted-meta">Web : ${escapeHtml(p.webUsername)}</div>` : '';
        return `
          <tr>
            <td class="tabular-nums">${escapeHtml(p.chatId)}</td>
            <td><strong>${escapeHtml(tgName)}</strong>${webNote}</td>
            <td class="tabular-nums">${p.creationsToday ?? 0} / ${p.effectiveDailyQuota ?? '—'} (tot. ${p.totalCreations ?? 0})</td>
            <td><input class="inline-num-input compact-w" type="number" min="0" max="5000" placeholder="Défaut" data-pub-daily="${escapeHtml(p.chatId)}" value="${p.customDailyQuota ?? ''}" /></td>
            <td><input class="inline-num-input compact-w" type="number" min="0" max="5000" placeholder="Défaut" data-pub-max="${escapeHtml(p.chatId)}" value="${p.customMaxAccounts ?? ''}" /></td>
            <td><span class="status-text ${p.suspended ? 'status-err' : 'status-ok'}">${p.suspended ? 'Suspendu' : 'Actif'}</span></td>
            <td>
              <div class="btn-group">
                <button class="btn-ghost" type="button" data-pub-save="${escapeHtml(p.chatId)}">Sauver</button>
                <button class="btn-ghost" type="button" data-pub-suspend="${escapeHtml(p.chatId)}" data-next-susp="${p.suspended ? '0' : '1'}">${p.suspended ? 'Réactiver' : 'Suspendre'}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    el.ybPublicUsersTbody.querySelectorAll('[data-pub-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const chatId = btn.getAttribute('data-pub-save');
        const dailyInput = el.ybPublicUsersTbody.querySelector(`[data-pub-daily="${chatId}"]`);
        const maxInput = el.ybPublicUsersTbody.querySelector(`[data-pub-max="${chatId}"]`);
        try {
          await ybApi(`/public-users/${encodeURIComponent(chatId)}`, 'PATCH', {
            customDailyQuota: dailyInput && dailyInput.value.trim() !== '' ? Number(dailyInput.value) : null,
            customMaxAccounts: maxInput && maxInput.value.trim() !== '' ? Number(maxInput.value) : null,
          });
          showToast('Quotas utilisateur mis à jour');
          await loadYbPublicUsers();
          await loadYbAuditLogs().catch(() => {});
        } catch (err) {
          showAlert('Modification quota', err.message, true);
        }
      });
    });

    el.ybPublicUsersTbody.querySelectorAll('[data-pub-suspend]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const chatId = btn.getAttribute('data-pub-suspend');
        const suspended = btn.getAttribute('data-next-susp') === '1';
        try {
          await ybApi(`/public-users/${encodeURIComponent(chatId)}`, 'PATCH', { suspended });
          showToast(suspended ? 'Utilisateur suspendu' : 'Utilisateur réactivé');
          await loadYbPublicUsers();
          await loadYbAuditLogs().catch(() => {});
        } catch (err) {
          showAlert('Suspension', err.message, true);
        }
      });
    });
  }

  async function loadYbAuditLogs() {
    if (currentUser?.role !== 'admin' || !el.ybAuditTbody) return;
    ybAuditLogsCache = await ybApi('/audit-logs?limit=80');
    if (!ybAuditLogsCache.length) {
      el.ybAuditTbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Aucune action enregistrée.</td></tr>';
      return;
    }
    el.ybAuditTbody.innerHTML = ybAuditLogsCache
      .map(
        (a) => `
        <tr>
          <td class="tabular-nums">${escapeHtml(new Date(a.ts).toLocaleString('fr-FR'))}</td>
          <td>${escapeHtml(a.actorName || 'admin')}</td>
          <td><span class="badge-role">${escapeHtml(a.action)}</span></td>
          <td class="tabular-nums">${escapeHtml(a.target || '—')}</td>
          <td>${escapeHtml(a.detail || '—')}</td>
        </tr>`
      )
      .join('');
  }

  async function loadYbProfiles() {
    ybProfilesCache = await ybApi('/profiles');
    renderDashboardMetrics();
    if (!el.ybProfilesTbody) return;
    if (!ybProfilesCache.length) {
      el.ybProfilesTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucune configuration enregistrée.</td></tr>';
      return;
    }
    el.ybProfilesTbody.innerHTML = ybProfilesCache
      .map(
        (p) => `
        <tr>
          <td><strong>${escapeHtml(p.label)}</strong></td>
          <td class="tabular-nums">.${escapeHtml(p.app)}</td>
          <td class="tabular-nums">${escapeHtml(p.sshuser)}@${escapeHtml(p.sshhost)}:${p.port}</td>
          <td>${escapeHtml(p.owner || 'moi')}</td>
          <td class="tabular-nums">${escapeHtml(new Date(p.expiresISO).toLocaleString('fr-FR'))}</td>
          <td>
            <div class="btn-group">
              <button class="btn-ghost" type="button" data-yb-export="${p.id}" data-yb-name="${escapeHtml(p.label)}.${escapeHtml(p.app)}">Exporter</button>
              <button class="btn-ghost" type="button" data-yb-codes="${p.id}">Codes App</button>
              <button class="btn-ghost" type="button" data-yb-del-prof="${p.id}">Supprimer</button>
            </div>
          </td>
        </tr>`
      )
      .join('');

    el.ybProfilesTbody.querySelectorAll('[data-yb-export]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-yb-export');
        const fname = btn.getAttribute('data-yb-name') || 'configuration.npvs';
        await downloadAuthenticated(`/api/yb/profiles/${id}/export`, fname);
        await loadYbHistory().catch(() => {});
      });
    });

    el.ybProfilesTbody.querySelectorAll('[data-yb-codes]').forEach((btn) => {
      btn.addEventListener('click', () => showProfileVpnCodes(btn.getAttribute('data-yb-codes')));
    });

    el.ybProfilesTbody.querySelectorAll('[data-yb-del-prof]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await ybApi(`/profiles/${btn.getAttribute('data-yb-del-prof')}`, 'DELETE');
        showToast('Configuration supprimée');
        await loadYbProfiles();
        await loadYbHistory();
        scheduleFirestoreAdminBackup();
      });
    });

    if (window.DanaelFirebase?.getStatus().signedIn) {
      window.DanaelFirebase.syncYoungBoyProfilesToFirestore(ybProfilesCache).catch(() => {});
    }
  }

  async function loadYbHistory() {
    ybHistoryCache = await ybApi('/history').catch(() => []);
    renderDashboardMetrics();
    if (!el.ybHistoryTbody) return;
    if (!ybHistoryCache || !ybHistoryCache.length) {
      el.ybHistoryTbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Aucun événement enregistré.</td></tr>';
      return;
    }
    const actionLabels = {
      created: 'Création',
      exported: 'Export',
      expired: 'Expiration 4j',
      deleted: 'Suppression',
      adjoint_created: 'Nouvel adjoint',
    };
    el.ybHistoryTbody.innerHTML = ybHistoryCache
      .map((h) => {
        const cls =
          h.action === 'created' || h.action === 'exported'
            ? 'status-ok'
            : h.action === 'expired'
              ? 'status-warn'
              : h.action === 'deleted'
                ? 'status-err'
                : 'status-muted';
        return `
          <tr>
            <td class="tabular-nums">${escapeHtml(new Date(h.ts).toLocaleString('fr-FR'))}</td>
            <td><span class="status-text ${cls}">${escapeHtml(actionLabels[h.action] || h.action)}</span></td>
            <td>${escapeHtml(h.ownerName || '—')}</td>
            <td><strong>${escapeHtml(h.label || '—')}</strong>${h.app ? ` (.${escapeHtml(h.app)})` : ''}</td>
            <td class="tabular-nums">${escapeHtml(h.detail || '—')}</td>
          </tr>
        `;
      })
      .join('');
  }

  el.ybSshSource?.addEventListener('change', () => {
    const id = Number(el.ybSshSource.value);
    if (!id) {
      if (el.ybSourceId) el.ybSourceId.value = '';
      return;
    }
    const acc = (stateCache.accounts || []).find((a) => Number(a.id) === id);
    if (acc) applySshAccountToGenerator(acc);
  });

  el.btnYbAutofillSsh?.addEventListener('click', () => {
    const accounts = stateCache.accounts || [];
    if (!accounts.length) {
      showAlert('Aucun compte SSH disponible', 'Créez d’abord un compte SSH depuis « Créer un Compte ».', true);
      return;
    }
    const latest = accounts[0];
    if (el.ybSshSource) el.ybSshSource.value = String(latest.id);
    applySshAccountToGenerator(latest);
  });

  el.ybSetupForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const payload = Object.fromEntries(new FormData(ev.target));
      const res = await ybApi('/setup', 'POST', payload);
      ybToken = res.token;
      ev.target.reset();
      showToast('Compte Administrateur activé');
      await refreshYoungBoy();
    } catch (err) {
      showAlert('Initialisation', err.message, true);
    }
  });

  el.ybLoginForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const payload = Object.fromEntries(new FormData(ev.target));
      const res = await ybApi('/login', 'POST', payload);
      ybToken = res.token;
      ev.target.reset();
      showToast(`Connecté (${res.user.username})`);
      await refreshYoungBoy();
    } catch (err) {
      showAlert('Connexion refusée', err.message, true);
    }
  });

  async function doLogout() {
    await ybApi('/logout', 'POST').catch(() => {});
    ybToken = '';
    activeView = 'dashboard';
    showToast('Déconnecté');
    await refreshYoungBoy();
  }

  el.btnYbLogout?.addEventListener('click', doLogout);
  el.btnYbLogoutSide?.addEventListener('click', doLogout);

  el.publicSettingsForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const payload = {
        publicBotEnabled: el.pubBotEnabled?.value === 'true',
        publicWebEnabled: el.pubWebEnabled?.value === 'true',
        dailyLimit: Number(el.pubDailyLimit?.value ?? 2),
        maxActiveAccounts: Number(el.pubMaxActive?.value ?? 3),
        cooldownSeconds: Number(el.pubCooldown?.value ?? 45),
        spamMaxMsgsPer15s: Number(el.pubSpamLimit?.value ?? 8),
      };
      await ybApi('/public-settings', 'PUT', payload);
      showToast('Limites semi-publiques enregistrées');
      await Promise.all([
        loadPublicSettings(),
        loadYbPublicUsers().catch(() => {}),
        loadYbAuditLogs().catch(() => {}),
      ]);
      scheduleFirestoreAdminBackup();
    } catch (err) {
      showAlert('Paramètres publics', err.message, true);
    }
  });

  el.btnReloadRuntimeEnv?.addEventListener('click', () => {
    loadRuntimeEnv()
      .then(() => showToast('Variables rechargées'))
      .catch((err) => showAlert('Variables serveur', err.message, true));
  });

  el.runtimeEnvForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const values = {};
      el.runtimeEnvFields?.querySelectorAll('[data-runtime-key]').forEach((input) => {
        const k = input.getAttribute('data-runtime-key');
        if (k) values[k] = String(input.value ?? '').trim();
      });
      const res = await api('/api/admin/runtime-env', {
        method: 'POST',
        body: JSON.stringify({ values }),
      });
      runtimeEnvCache = res;
      renderRuntimeEnv(res);
      showToast('Variables serveur enregistrées et appliquées');
      await refreshState().catch(() => {});
    } catch (err) {
      showAlert('Variables serveur', err.message, true);
    }
  });

  el.mobileCatalogProtoFilter?.addEventListener('change', () => renderMobileCatalog());
  el.btnRefreshMobileCatalog?.addEventListener('click', () => {
    loadMobileCatalog()
      .then(() => showToast('Catalogue actualisé'))
      .catch((err) => showAlert('Catalogue mobile', err.message, true));
  });
  el.btnTestMobileCatalog?.addEventListener('click', () => {
    const srvIdx = Number(el.mobileServerSelect?.value ?? 0);
    const twIdx = Number(el.mobileTweakSelect?.value ?? -1);
    void runMobileCatalogProbe(srvIdx, twIdx);
  });

  el.btnWrgRefresh?.addEventListener('click', () => {
    loadWrgPanel()
      .then(() => showToast('Relais WRG actualisés'))
      .catch((err) => showAlert('Orange WRG', err.message, true));
  });

  el.btnWrgProbeAll?.addEventListener('click', () => {
    void runWrgProbe(null);
  });

  el.wrgImportForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const content = String(el.wrgImportJson?.value || '').trim();
    if (!content) return;
    try {
      const res = await api('/api/vpn/wrg/import', {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      wrgCache = res;
      renderWrgPanel();
      if (el.wrgImportJson) el.wrgImportJson.value = '';
      await loadMobileCatalog().catch(() => {});
      showToast(`Configuration Orange WRG enregistrée (${res.relays?.length || 0} relais)`);
    } catch (err) {
      showAlert('Import WRG', err.message, true);
    }
  });

  el.ybUserForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const fd = Object.fromEntries(new FormData(ev.target));
      const payload = {
        username: String(fd.username || '').trim(),
        password: String(fd.password || ''),
        telegramChatId: String(fd.telegramChatId || '').trim(),
        maxDailyCreations: Number(fd.maxDailyCreations || 20),
        maxActiveConfigs: Number(fd.maxActiveConfigs || 50),
      };
      await ybApi('/users', 'POST', payload);
      ev.target.reset();
      const dailyDef = el.ybUserForm.querySelector('[name="maxDailyCreations"]');
      const maxDef = el.ybUserForm.querySelector('[name="maxActiveConfigs"]');
      if (dailyDef) dailyDef.value = '20';
      if (maxDef) maxDef.value = '50';
      showToast('Adjoint créé');
      await loadYbUsers();
      await loadYbHistory();
      await loadYbAuditLogs().catch(() => {});
      scheduleFirestoreAdminBackup();
    } catch (err) {
      showAlert('Création adjoint', err.message, true);
    }
  });

  el.ybProfileForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const payload = Object.fromEntries(new FormData(ev.target));
      const created = await ybApi('/profiles', 'POST', payload);
      const chosenHost = el.ybHostInput?.value.trim() || 'm.batch.com';
      const safeLabel = String(payload.label || 'configuration').replace(/[^\w-]/g, '_') || 'configuration';
      const appType = payload.app === 'dark' ? 'dark' : 'npvs';
      ev.target.reset();
      if (el.ybSshHostPreset) {
        el.ybSshHostPreset.value = SSH_HOST_PRESETS.includes(chosenHost) ? chosenHost : '__custom__';
      }
      el.ybProfileForm.querySelector('[name="sshhost"]').value = chosenHost;
      el.ybProfileForm.querySelector('[name="front"]').value = chosenHost;
      el.ybProfileForm.querySelector('[name="backend"]').value = 'crashlyticsreports-pa.googleapis.com';
      el.ybProfileForm.querySelector('[name="port"]').value = '80';
      if (el.ybSourceId) el.ybSourceId.value = '';
      if (el.ybPayloadInput) el.ybPayloadInput.value = DEFAULT_YB_PAYLOAD;
      showToast('Configuration générée et téléchargée (expire après 4 jours)');
      await loadYbProfiles();
      await loadYbHistory();
      scheduleFirestoreAdminBackup();
      if (created?.id) {
        await downloadAuthenticated(`/api/yb/profiles/${created.id}/export`, `${safeLabel}.${appType}`);
      }
    } catch (err) {
      showAlert('Création config', err.message, true);
    }
  });

  function displayVpnCodesBox(data) {
    if (!el.vpnCodesPreview) return;
    if (el.vpnCodesTitle) {
      el.vpnCodesTitle.textContent = `Codes Mobile pour : ${data.label || 'Configuration'}`;
    }
    if (el.vpnOnlineCodeOut) el.vpnOnlineCodeOut.value = data.onlineCode || '';
    if (el.vpnOfflineCodeOut) el.vpnOfflineCodeOut.value = data.offlineCode || '';
    el.vpnCodesPreview.hidden = false;
    switchView('configs');
    el.vpnCodesPreview.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function showProfileVpnCodes(profileId) {
    try {
      const data = await api(`/api/vpn/profiles/${encodeURIComponent(profileId)}/codes`);
      displayVpnCodesBox(data);
      showToast('Codes Online & Offline prêts');
    } catch (err) {
      showAlert('Codes Mobile', err.message, true);
    }
  }

  async function showAccountVpnCodes(accountId) {
    try {
      const hostQ = encodeURIComponent(selectedExportHost);
      const data = await api(`/api/vpn/accounts/${encodeURIComponent(accountId)}/codes?sshhost=${hostQ}`);
      displayVpnCodesBox(data);
      showToast('Codes Online & Offline prêts');
    } catch (err) {
      showAlert('Codes Mobile', err.message, true);
    }
  }

  function renderVpnConnections(connections) {
    if (!el.vpnConnectionsTbody) return;
    if (!connections || !connections.length) {
      el.vpnConnectionsTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucune session mobile connectée actuellement.</td></tr>';
      return;
    }
    el.vpnConnectionsTbody.innerHTML = connections
      .map((c) => {
        const cls = c.status === 'connected' ? 'status-ok' : c.status === 'reconnecting' ? 'status-warn' : 'status-muted';
        const dl = c.downloadMbps != null ? `${c.downloadMbps} Mbps` : '—';
        const ul = c.uploadMbps != null ? `${c.uploadMbps} Mbps` : '—';
        return `
          <tr>
            <td><strong>${escapeHtml(c.username)}</strong> (${escapeHtml(c.role)})</td>
            <td>${escapeHtml((c.platform || '').toUpperCase())} · ${escapeHtml(c.deviceName || 'Mobile')}</td>
            <td class="tabular-nums">${escapeHtml(c.serverName)} (${escapeHtml(c.sshHost)})</td>
            <td class="num">${c.pingMs != null ? `${c.pingMs} ms` : '—'}</td>
            <td class="num">${escapeHtml(dl)} / ${escapeHtml(ul)}</td>
            <td><span class="status-text ${cls}">${escapeHtml(c.status)}</span></td>
          </tr>
        `;
      })
      .join('');
  }

  el.btnCopyOnlineCode?.addEventListener('click', () => {
    if (el.vpnOnlineCodeOut?.value) copyText(el.vpnOnlineCodeOut.value);
  });
  el.btnCopyOfflineCode?.addEventListener('click', () => {
    if (el.vpnOfflineCodeOut?.value) copyText(el.vpnOfflineCodeOut.value);
  });

  el.vpnImportFile?.addEventListener('change', async () => {
    const file = el.vpnImportFile.files?.[0];
    if (!file || !el.vpnImportInput) return;
    el.vpnImportInput.value = await file.text();
    showToast(`Fichier chargé : ${file.name}`);
  });

  el.vpnImportForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const content = (el.vpnImportInput?.value || '').trim();
    if (!content) return;
    try {
      const res = await api('/api/vpn/profiles/import', {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      if (el.vpnImportInput) el.vpnImportInput.value = '';
      showToast(res.imported ? `Configuration importée : ${res.profile?.label || ''}` : `Configuration liée : ${res.label || ''}`);
      await loadYbProfiles();
      await loadYbHistory();
    } catch (err) {
      showAlert('Import impossible', err.message, true);
    }
  });

  el.btnRefreshVpnConns?.addEventListener('click', async () => {
    try {
      const res = await api('/api/vpn/connections');
      renderVpnConnections(res.connections || []);
      showToast('Connexions mobiles actualisées');
    } catch (err) {
      showAlert('Connexions Mobiles', err.message, true);
    }
  });

  // --- Supervision des Connexions (UDP + Quota + Blocage) ---
  function renderSupervision(ov) {
    if (!ov) return;
    supervisionOverviewCache = ov;
    const st = ov.stats || {};
    const recv = ov.receiver || {};

    const liveDl = Number(st.totalDownloadMbps || 0);
    const liveUl = Number(st.totalUploadMbps || 0);
    if (el.supKpiConnected) el.supKpiConnected.textContent = String(st.connectedCount ?? 0);
    if (el.supKpiSessionsSub) el.supKpiSessionsSub.textContent = `${st.activeSessionsCount ?? 0} session(s)`;
    if (el.kpiConnected) el.kpiConnected.textContent = String(st.connectedCount ?? 0);
    if (el.kpiConnectedSub) {
      el.kpiConnectedSub.textContent = `${st.activeSessionsCount ?? 0} session(s) · ↓${liveDl.toFixed(2)} / ↑${liveUl.toFixed(2)} Mbps`;
    }
    if (el.supKpiDisconnected) el.supKpiDisconnected.textContent = String(st.disconnectedCount ?? 0);
    if (el.supKpiUnknownSub) el.supKpiUnknownSub.textContent = `${st.unknownCount ?? 0} inconnu(s)`;
    if (el.supKpiBlocked) el.supKpiBlocked.textContent = String(st.blockedCount ?? 0);
    const srvList = Array.isArray(ov.servers) ? ov.servers : [];
    const srvOnline = srvList.filter((s) => s.status === 'EN LIGNE').length;
    if (el.supKpiServersSub) el.supKpiServersSub.textContent = `${srvOnline}/${srvList.length} serveur(s)`;
    if (el.supKpiTraffic) el.supKpiTraffic.textContent = formatBytes(st.totalBytes ?? 0);
    if (el.supKpiTrafficSub) {
      el.supKpiTrafficSub.textContent = `↓ ${formatBytes(st.totalRxBytes ?? 0)} / ↑ ${formatBytes(st.totalTxBytes ?? 0)} · ↓${liveDl.toFixed(2)}/↑${liveUl.toFixed(2)} Mbps`;
    }
    renderDashboardLivePanel();

    if (el.supReceiverStatus) {
      if (recv.udpListening) {
        const pkts = recv.packetsAccepted != null ? ` · ${recv.packetsAccepted} accepté(s), ${recv.packetsRejected ?? 0} rejeté(s)` : '';
        el.supReceiverStatus.textContent = `Récepteur UDP :${recv.udpPort || 41234} actif${pkts}`;
      } else {
        el.supReceiverStatus.textContent = `Ingestion HTTP active · Port UDP ${recv.udpPort || 41234}`;
      }
    }

    if (el.supAccountsTbody) {
      let accs = Array.isArray(ov.accounts) ? ov.accounts.slice() : [];
      if (supFilter === 'connected') accs = accs.filter((a) => a.status === 'CONNECTÉ');
      else if (supFilter === 'disconnected') accs = accs.filter((a) => a.status === 'DÉCONNECTÉ');
      else if (supFilter === 'unknown') accs = accs.filter((a) => a.status === 'ÉTAT INCONNU');
      else if (supFilter === 'blocked') accs = accs.filter((a) => a.blocked);

      const q = supSearchQuery.trim().toLowerCase();
      if (q) {
        accs = accs.filter(
          (a) =>
            String(a.sshUsername || '').toLowerCase().includes(q) ||
            String(a.serverAddress || '').toLowerCase().includes(q) ||
            String(a.ownerName || '').toLowerCase().includes(q) ||
            String(a.remoteIp || '').toLowerCase().includes(q)
        );
      }

      if (!accs.length) {
        el.supAccountsTbody.innerHTML = '<tr><td colspan="8" class="empty-cell">Aucun compte SSH correspondant aux filtres.</td></tr>';
      } else {
        el.supAccountsTbody.innerHTML = accs
          .map((a) => {
            const stCls =
              a.status === 'CONNECTÉ'
                ? 'sup-connected'
                : a.status === 'ÉTAT INCONNU'
                  ? 'sup-unknown'
                  : 'sup-disconnected';
            const blockedTag = a.blocked
              ? ` <span class="sup-badge sup-blocked" title="${escapeHtml(a.blockedReason || 'Bloqué')}">BLOQUÉ</span>`
              : '';
            const actText = a.connectionDurationSec > 0
              ? `Durée ${formatDuration(a.connectionDurationSec)}`
              : a.lastActivityAt
                ? `Vu ${fmtRelative(a.lastActivityAt * 1000)}`
                : 'Jamais vu';
            const pct = a.usagePct != null ? Math.min(100, Math.max(0, Number(a.usagePct))) : 0;
            const fillCls = a.blocked || pct >= 95 ? 'danger' : pct >= 75 ? 'warn' : '';
            const limitTxt = a.bandwidthLimitBytes > 0 ? `/ ${formatBytes(a.bandwidthLimitBytes)}` : '/ Illimité';
            const barHtml =
              a.bandwidthLimitBytes > 0
                ? `<div class="quota-bar-wrap"><div class="quota-bar-fill ${fillCls}" style="width:${pct}%"></div></div>`
                : '';
            const limitMbCurrent = a.bandwidthLimitBytes > 0 ? Math.round(a.bandwidthLimitBytes / 1048576) : 0;
            const speedBadge = a.status === 'CONNECTÉ'
              ? `<div class="muted-meta" style="color:#4ade80;">⚡ ↓${Number(a.downloadMbps || 0).toFixed(2)} / ↑${Number(a.uploadMbps || 0).toFixed(2)} Mbps${a.pingMs != null ? ` · ${a.pingMs}ms` : ''}</div>`
              : '';
            return `
              <tr>
                <td>
                  <strong>${escapeHtml(a.sshUsername)}</strong>
                  <div class="muted-meta">${escapeHtml(a.ownerName || 'admin')} (${escapeHtml(a.ownerRole || '')})</div>
                </td>
                <td class="tabular-nums">${escapeHtml(a.serverAddress || a.serverId || '—')}</td>
                <td>
                  <span class="sup-badge ${stCls}">${escapeHtml(a.status)}</span>${blockedTag}
                  ${speedBadge}
                  ${a.blockedReason ? `<div class="muted-meta">${escapeHtml(a.blockedReason)}</div>` : ''}
                </td>
                <td class="num tabular-nums">${a.activeSessionsCount ?? 0}</td>
                <td class="tabular-nums">${escapeHtml(a.remoteIp || '—')}</td>
                <td class="tabular-nums">${escapeHtml(actText)}<div class="muted-meta">${a.lastConnectedAt ? `Dern. co : ${escapeHtml(fmtTime(a.lastConnectedAt))}` : ''}</div></td>
                <td class="tabular-nums">
                  <span>${escapeHtml(formatBytes(a.totalBytes))} ${escapeHtml(limitTxt)}</span>
                  ${barHtml}
                </td>
                <td>
                  <div class="btn-group">
                    ${
                      a.blocked
                        ? `<button class="btn-ghost" type="button" data-sup-unblock="${escapeHtml(a.sshUsername)}">Débloquer</button>`
                        : `<button class="btn-ghost" type="button" data-sup-block="${escapeHtml(a.sshUsername)}">Bloquer</button>`
                    }
                    <button class="btn-ghost" type="button" data-sup-limit="${escapeHtml(a.sshUsername)}" data-sup-limit-mb="${limitMbCurrent}">Quota</button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('');

        el.supAccountsTbody.querySelectorAll('[data-sup-block]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const uname = btn.getAttribute('data-sup-block');
            if (!uname) return;
            try {
              await api(`/api/supervision/accounts/${encodeURIComponent(uname)}/block`, {
                method: 'POST',
                body: JSON.stringify({ reason: 'Blocage manuel depuis supervision' }),
              });
              showToast(`Compte ${uname} bloqué`);
              await refreshSupervision();
            } catch (err) {
              showAlert('Blocage refusé', err.message, true);
            }
          });
        });

        el.supAccountsTbody.querySelectorAll('[data-sup-unblock]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const uname = btn.getAttribute('data-sup-unblock');
            if (!uname) return;
            try {
              await api(`/api/supervision/accounts/${encodeURIComponent(uname)}/unblock`, { method: 'POST' });
              showToast(`Compte ${uname} débloqué`);
              await refreshSupervision();
            } catch (err) {
              showAlert('Déblocage refusé', err.message, true);
            }
          });
        });

        el.supAccountsTbody.querySelectorAll('[data-sup-limit]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const uname = btn.getAttribute('data-sup-limit') || '';
            const curMb = Number(btn.getAttribute('data-sup-limit-mb') || 0);
            supLimitTargetUser = uname;
            if (el.supLimitTargetLabel) el.supLimitTargetLabel.textContent = `Compte SSH : ${uname}`;
            if (el.supLimitMbInput) el.supLimitMbInput.value = String(curMb);
            if (el.supLimitBar) {
              el.supLimitBar.hidden = false;
              el.supLimitMbInput?.focus();
            }
          });
        });
      }
    }

    if (el.supServersTbody) {
      if (!srvList.length) {
        el.supServersTbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Aucun serveur détecté.</td></tr>';
      } else {
        el.supServersTbody.innerHTML = srvList
          .map((s) => {
            const srvCls =
              s.status === 'EN LIGNE'
                ? 'sup-connected'
                : s.status === 'DÉGRADÉ'
                  ? 'sup-unknown'
                  : 'sup-disconnected';
            const metaLine = [s.host || '', s.region || ''].filter(Boolean).join(' · ');
            return `
              <tr>
                <td><strong>${escapeHtml(s.name || s.serverId)}</strong><div class="muted-meta">${escapeHtml(metaLine)}</div></td>
                <td><span class="sup-badge ${srvCls}">${escapeHtml(s.status || 'HORS LIGNE')}</span></td>
                <td class="num tabular-nums">${s.onlineUsersCount ?? 0}</td>
                <td class="num tabular-nums">${s.activeSessionsCount ?? 0}</td>
                <td class="num tabular-nums">${s.packetsReceived ?? 0}</td>
              </tr>
            `;
          })
          .join('');
      }
    }

    if (el.supSessionsTbody) {
      const sessList = Array.isArray(ov.sessions) ? ov.sessions : [];
      const nowSecVal = Math.floor(Date.now() / 1000);
      if (!sessList.length) {
        el.supSessionsTbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Aucune session active en ce moment.</td></tr>';
      } else {
        el.supSessionsTbody.innerHTML = sessList
          .map((s) => {
            const dur = Math.max(0, nowSecVal - Number(s.startedAt || nowSecVal));
            const sDl = Number(s.downloadMbps || 0).toFixed(2);
            const sUl = Number(s.uploadMbps || 0).toFixed(2);
            return `
              <tr>
                <td><strong>${escapeHtml(s.sshUsername)}</strong></td>
                <td class="tabular-nums">${escapeHtml(s.sessionId)} · ${escapeHtml(s.serverHost || s.serverId)}${s.uncertain ? ' <span class="sup-badge sup-unknown">INCERTAIN</span>' : ''}</td>
                <td class="num tabular-nums">${escapeHtml(formatDuration(dur))}</td>
                <td class="num tabular-nums">
                  ${escapeHtml(formatBytes((s.rxBytes || 0) + (s.txBytes || 0)))}
                  <div class="muted-meta" style="color:#4ade80;">↓${sDl} / ↑${sUl} Mbps${s.pingMs != null ? ` · ${s.pingMs}ms` : ''}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    if (el.supEventsTbody) {
      const evList = Array.isArray(ov.events) ? ov.events.slice(0, 40) : [];
      if (!evList.length) {
        el.supEventsTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucun événement de connexion enregistré.</td></tr>';
      } else {
        el.supEventsTbody.innerHTML = evList
          .map(
            (e) => `
              <tr>
                <td class="tabular-nums">${escapeHtml(fmtDateTime(e.ts))}</td>
                <td><span class="badge-role">${escapeHtml(e.type)}</span></td>
                <td><strong>${escapeHtml(e.sshUsername)}</strong></td>
                <td class="tabular-nums">${escapeHtml(e.serverHost || e.serverId || '—')}</td>
                <td class="num tabular-nums">${escapeHtml(formatBytes((e.rxBytes || 0) + (e.txBytes || 0)))}</td>
                <td>${escapeHtml(e.detail || '—')}</td>
              </tr>
            `
          )
          .join('');
      }
    }
  }

  async function refreshSupervision() {
    if (!currentUser || currentUser.role === 'public') return;
    const ov = await api('/api/supervision/overview');
    renderSupervision(ov);
  }

  function connectSupervisionStream() {
    if (!currentUser || currentUser.role === 'public' || typeof EventSource === 'undefined') return;
    if (supEventSource) {
      supEventSource.close();
      supEventSource = null;
    }
    try {
      const es = new EventSource('/api/supervision/stream');
      supEventSource = es;
      es.addEventListener('supervision', (ev) => {
        try {
          const ov = JSON.parse(ev.data);
          renderSupervision(ov);
        } catch {
          // ignore
        }
      });
      es.onerror = () => {
        if (supEventSource === es) {
          es.close();
          supEventSource = null;
        }
      };
    } catch {
      // fallback via WebSocket supervision_update
    }
  }

  el.btnSupRefresh?.addEventListener('click', async () => {
    try {
      await refreshSupervision();
      showToast('Supervision actualisée');
    } catch (err) {
      showAlert('Supervision', err.message, true);
    }
  });

  el.supSearch?.addEventListener('input', () => {
    supSearchQuery = el.supSearch.value || '';
    if (supervisionOverviewCache) renderSupervision(supervisionOverviewCache);
  });

  el.supFilterGroup?.querySelectorAll('[data-sup-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      supFilter = btn.getAttribute('data-sup-filter') || 'all';
      el.supFilterGroup.querySelectorAll('[data-sup-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      if (supervisionOverviewCache) renderSupervision(supervisionOverviewCache);
    });
  });

  el.btnSupLimitCancel?.addEventListener('click', () => {
    supLimitTargetUser = '';
    if (el.supLimitBar) el.supLimitBar.hidden = true;
  });

  el.supLimitBar?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!supLimitTargetUser) return;
    const limitMb = Math.max(0, Number(el.supLimitMbInput?.value || 0));
    try {
      await api(`/api/supervision/accounts/${encodeURIComponent(supLimitTargetUser)}/limit`, {
        method: 'POST',
        body: JSON.stringify({ limitMb }),
      });
      showToast(limitMb > 0 ? `Quota ${supLimitTargetUser} : ${limitMb} Mo` : `Quota ${supLimitTargetUser} : Illimité`);
      supLimitTargetUser = '';
      if (el.supLimitBar) el.supLimitBar.hidden = true;
      await refreshSupervision();
    } catch (err) {
      showAlert('Erreur quota', err.message, true);
    }
  });

  el.btnSupLoadAgent?.addEventListener('click', async () => {
    try {
      const info = await api('/api/supervision/agent-setup');
      if (el.supAgentUdp) el.supAgentUdp.textContent = info.udpEndpoint || '—';
      if (el.supAgentHttp) el.supAgentHttp.textContent = info.httpIngestUrl || '—';
      if (el.supAgentSecret) el.supAgentSecret.textContent = info.secret || '—';
      if (el.supAgentFmt) el.supAgentFmt.textContent = info.canonicalFormat || '—';
      if (el.supAgentScript) el.supAgentScript.textContent = info.bashHookSnippet || '# Non disponible';
      if (el.supAgentInfo) el.supAgentInfo.hidden = false;
      showToast('Paramètres agent UDP affichés');
    } catch (err) {
      showAlert('Agent UDP', err.message, true);
    }
  });

  el.btnSupCopyAgent?.addEventListener('click', () => {
    const txt = el.supAgentScript?.textContent || '';
    if (txt) void copyText(txt);
  });

  // --- UDP Hysteria / Serveur Custom SocksTunnel & ZIVPN Generator ---
  function formatSocksTunnelCopyBlock(h) {
    if (h.socksTunnelSummary) return h.socksTunnelSummary;
    return [
      'UDP Request Type: Custom server',
      `Enable Binding: ${h.enableBinding ? 'ON' : 'OFF'}`,
      `Server IP: ${h.serverHost}`,
      `Username: ${h.username || 'yb-udp'}`,
      `Password: ${h.password || h.authPassword || ''}`,
      `Start Port (1-65535): ${h.startPort ?? 6000}`,
      `End Port (1-65535): ${h.endPort ?? 19999}`,
      `Sender Counter (1-255): ${h.senderCounter ?? 1}`,
      `Receiver Counter (1-255): ${h.receiverCounter ?? 1}`,
    ].join('\n');
  }

  function formatZivpnCopyBlock(h) {
    if (h.zivpnSummary) return h.zivpnSummary;
    const pwd = h.password || h.authPassword || '';
    const zPort = h.port || 5667;
    const expStr =
      h.expiresDate ||
      new Date(h.expiresAt || Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
    return [
      '✅ TUNNEL ZIVPN CRÉÉ',
      '━━━━━━━━━━━━━━━━━━',
      `🔑 Mot de passe: ${pwd}`,
      `📅 Expire: ${expStr}`,
      `🌐 Serveur: ${h.serverHost}:${zPort}`,
      `🔌 Ports UDP: ${h.portHopping || `${h.startPort ?? 6000}-${h.endPort ?? 19999}`}`,
    ].join('\n');
  }

  function renderHysteriaConfigs(list) {
    hysteriaConfigsCache = Array.isArray(list) ? list : [];
    if (!el.hysteriaTbody) return;
    if (!hysteriaConfigsCache.length) {
      el.hysteriaTbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Aucune configuration UDP générée.</td></tr>';
      return;
    }
    const modeLabel = (m, v) => {
      if (m === 'zivpn') return 'ZIVPN UDP';
      if (m === 'ssh_udp') return 'SSH + UDP';
      if (m === 'udp_custom') return 'UDP CUSTOM';
      return `UDP ${(v || 'v2').toUpperCase()}`;
    };
    el.hysteriaTbody.innerHTML = hysteriaConfigsCache
      .map(
        (h) => {
          const stSummary = formatSocksTunnelCopyBlock(h);
          const zivSummary = formatZivpnCopyBlock(h);
          const sPort = h.startPort ?? 6000;
          const ePort = h.endPort ?? 19999;
          const sCnt = h.senderCounter ?? 1;
          const rCnt = h.receiverCounter ?? 1;
          const expStr =
            h.expiresDate ||
            (h.expiresAt ? new Date(h.expiresAt).toISOString().slice(0, 10) : '—');
          return `
          <tr>
            <td><strong>${escapeHtml(h.name)}</strong><div class="muted-meta">${escapeHtml(h.ownerName || 'admin')} · exp ${escapeHtml(expStr)}</div></td>
            <td><span class="badge-role">${escapeHtml(modeLabel(h.protocolMode, h.version))}</span></td>
            <td class="tabular-nums">
              <div>${escapeHtml(h.serverHost)}:${h.port} (${sPort}-${ePort})</div>
              <div class="muted-meta">User: ${escapeHtml(h.username || 'yb-udp')} · MdP: ${escapeHtml(h.password || h.authPassword || '')}</div>
            </td>
            <td class="tabular-nums">
              <div>Bind: ${h.enableBinding ? 'ON' : 'OFF'} · S${sCnt}/R${rCnt} · ↑${h.upMbps || 30}/↓${h.downMbps || 100} Mbps</div>
              <div class="muted-meta">Int: ${h.udpIntervalSec || 15}s · Buf: ${h.udpBufferKb || 256}Ko · MTU: ${h.udpMtu || 1400}</div>
            </td>
            <td>
              <div class="btn-group">
                <button class="btn-ghost" type="button" data-copy-zivpn="${escapeHtml(zivSummary)}">ZIVPN</button>
                <button class="btn-ghost" type="button" data-copy-sockstunnel="${escapeHtml(stSummary)}">SocksTunnel</button>
                <button class="btn-ghost" type="button" data-copy-hys="${escapeHtml(h.uri)}">Copier URI</button>
                ${h.offlineCode ? `<button class="btn-ghost" type="button" data-copy-hys-mobile="${escapeHtml(h.offlineCode)}">Code App</button>` : ''}
                <button class="btn-ghost" type="button" data-auth-dl="/api/hysteria/${encodeURIComponent(h.id)}/download?format=ziv" data-filename="${escapeHtml(h.name || 'zivpn')}.ziv">.ziv</button>
                <button class="btn-ghost" type="button" data-auth-dl="/api/hysteria/${encodeURIComponent(h.id)}/download" data-filename="${escapeHtml(h.name || 'udp-custom')}.json">JSON</button>
                <button class="btn-ghost" type="button" data-del-hys="${escapeHtml(h.id)}">Supprimer</button>
              </div>
            </td>
          </tr>
        `;
        }
      )
      .join('');

    el.hysteriaTbody.querySelectorAll('[data-copy-zivpn]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-zivpn') || ''));
    });

    el.hysteriaTbody.querySelectorAll('[data-copy-sockstunnel]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-sockstunnel') || ''));
    });

    el.hysteriaTbody.querySelectorAll('[data-copy-hys]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-hys') || ''));
    });

    el.hysteriaTbody.querySelectorAll('[data-copy-hys-mobile]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-hys-mobile') || ''));
    });

    el.hysteriaTbody.querySelectorAll('[data-del-hys]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-hys');
        if (!id) return;
        try {
          await api(`/api/hysteria/${encodeURIComponent(id)}`, { method: 'DELETE' });
          showToast('Config UDP supprimée');
          await refreshState();
          scheduleFirestoreAdminBackup();
        } catch (err) {
          showAlert('Suppression UDP', err.message, true);
        }
      });
    });
  }

  el.hysHost?.addEventListener('input', () => {
    if (el.hysHost) el.hysHost.dataset.userEdited = '1';
  });
  el.hysPort?.addEventListener('input', () => {
    if (el.hysPort) el.hysPort.dataset.userEdited = '1';
  });
  [el.vpsPublicHost, el.vpsUdpPort, el.vpsZivpnPort, el.vpsPortRange, el.vpsZivpnObfs].forEach((inp) => {
    inp?.addEventListener('input', () => {
      if (inp) inp.dataset.userEdited = '1';
    });
  });

  el.udpVpsSettingsForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const payload = {
        publicHost: el.vpsPublicHost?.value.trim() || '',
        udpCustomPort: Number(el.vpsUdpPort?.value || 41234),
        zivpnPort: Number(el.vpsZivpnPort?.value || 5667),
        portRange: el.vpsPortRange?.value.trim() || '6000-19999',
        zivpnObfs: el.vpsZivpnObfs?.value.trim() || 'zivpn',
      };
      const res = await api('/api/udp/settings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      [el.vpsPublicHost, el.vpsUdpPort, el.vpsZivpnPort, el.vpsPortRange, el.vpsZivpnObfs, el.hysHost, el.hysPort].forEach((inp) => {
        if (inp) delete inp.dataset.userEdited;
      });
      if (res.serverInfo) udpServerInfoCache = res.serverInfo;
      applyAppUdpServerDefaults(true);
      showToast('Adresse VPS UDP & Ports enregistrés');
      await refreshState();
      scheduleFirestoreAdminBackup();
    } catch (err) {
      showAlert('Paramètres VPS UDP', err.message, true);
    }
  });

  el.btnLoadVpsInstaller?.addEventListener('click', async () => {
    try {
      const info = await api('/api/supervision/agent-setup');
      if (el.vpsInstallerCmd) {
        el.vpsInstallerCmd.textContent = info.vpsInstallerCmd || '# Commande indisponible';
      }
      if (el.vpsInstallerBox) el.vpsInstallerBox.hidden = false;
      showToast('Commande d’installation VPS prête');
    } catch (err) {
      showAlert('Installeur VPS', err.message, true);
    }
  });

  el.btnCopyVpsInstaller?.addEventListener('click', () => {
    const cmd = el.vpsInstallerCmd?.textContent || '';
    if (cmd) void copyText(cmd);
  });

  const syncHysMportFromBounds = () => {
    if (el.hysStartPort && el.hysEndPort && el.hysMport) {
      const s = Number(el.hysStartPort.value || 6000);
      const e = Number(el.hysEndPort.value || 19999);
      if (s > 0 && e >= s) el.hysMport.value = `${s}-${e}`;
    }
  };
  el.hysStartPort?.addEventListener('input', syncHysMportFromBounds);
  el.hysEndPort?.addEventListener('input', syncHysMportFromBounds);

  el.btnHysAppDefault?.addEventListener('click', () => {
    if (el.hysHost) delete el.hysHost.dataset.userEdited;
    if (el.hysPort) delete el.hysPort.dataset.userEdited;
    applyAppUdpServerDefaults(true);
    showToast('Adresse et paramètres UDP de l’app appliqués');
  });

  el.btnHysGenCreds?.addEventListener('click', () => {
    const rndHex = Math.random().toString(16).slice(2, 8);
    const rndPass = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6).toUpperCase();
    const prefix = el.hysVersion?.value === 'zivpn' ? 'ziv' : 'yb-udp';
    if (el.hysUsername) el.hysUsername.value = `${prefix}-${rndHex}`;
    if (el.hysAuth) el.hysAuth.value = rndPass;
    showToast('Identifiants UDP générés');
  });

  el.btnCopyUdpPreview?.addEventListener('click', () => {
    const txt = el.udpCreatedPreviewPre?.textContent || '';
    if (txt) void copyText(txt);
  });

  el.hysVersion?.addEventListener('change', () => {
    const v = el.hysVersion.value;
    if (el.hysAuthLabel) {
      el.hysAuthLabel.textContent = v === 'zivpn' ? 'Mot de passe ZIVPN (Contraseña)' : 'Password (Zone Serveur UDP)';
    }
    if (!el.hysPort) return;
    delete el.hysPort.dataset.userEdited;
    const appPort = String(udpServerInfoCache?.udpPort || 41234);
    const zivPort = String(udpServerInfoCache?.zivpnPort || 5667);
    if (v === 'zivpn') {
      el.hysPort.value = zivPort;
      if (el.hysObfsPass && !el.hysObfsPass.value.trim()) {
        el.hysObfsPass.value = udpServerInfoCache?.zivpnObfs || 'zivpn';
      }
    } else if (v === 'udp_custom') {
      el.hysPort.value = appPort;
    } else if (v === 'v2' || v === 'v1') {
      el.hysPort.value = '443';
    }
  });

  el.hysteriaForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const modeVal = el.hysVersion?.value || 'udp_custom';
      const version = modeVal === 'v1' || modeVal === 'zivpn' ? 'v1' : 'v2';
      const protocolMode =
        modeVal === 'zivpn'
          ? 'zivpn'
          : modeVal === 'v1'
            ? 'hysteria1'
            : modeVal === 'v2'
              ? 'hysteria2'
              : 'udp_custom';
      const fallbackHost = udpServerInfoCache?.vpsConfigured
        ? (udpServerInfoCache?.resolvedIpv4 || udpServerInfoCache?.host || '')
        : (!udpServerInfoCache?.isCloudRunProxy ? (udpServerInfoCache?.host || window.location.hostname || '') : '');
      const chosenHost = (el.hysHost?.value.trim() || fallbackHost).replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
      if (!chosenHost || /\.run\.app$|^localhost$|^127\.0\.0\.1$/i.test(chosenHost)) {
        showAlert(
          'Adresse IP VPS requise',
          'Cette application web (.run.app / Cloud Run) ne peut pas servir de serveur UDP brut. Configurez l’IPv4 publique de votre VPS Linux à l’Étape 1 (ou saisissez-la dans Server IP).',
          true
        );
        return;
      }
      const fallbackPort =
        modeVal === 'zivpn' ? udpServerInfoCache?.zivpnPort || 5667 : udpServerInfoCache?.udpPort || 41234;
      const startPort = Math.max(1, Math.min(65535, Number(el.hysStartPort?.value || 6000)));
      const endPort = Math.max(startPort, Math.min(65535, Number(el.hysEndPort?.value || 19999)));
      const expiresDays = Math.max(1, Math.min(365, Number(el.hysExpiresDays?.value || 4)));
      const senderCounter = Math.max(1, Math.min(255, Number(el.hysSenderCounter?.value || 1)));
      const receiverCounter = Math.max(1, Math.min(255, Number(el.hysReceiverCounter?.value || 1)));
      const enableBinding = Boolean(el.hysEnableBinding?.checked);
      const res = await api('/api/hysteria', {
        method: 'POST',
        body: JSON.stringify({
          name: el.hysName?.value.trim() || undefined,
          version,
          protocolMode,
          serverHost: chosenHost,
          port: Number(el.hysPort?.value || fallbackPort),
          portHopping: el.hysMport?.value.trim() || `${startPort}-${endPort}`,
          enableBinding,
          startPort,
          endPort,
          expiresDays,
          senderCounter,
          receiverCounter,
          username: el.hysUsername?.value.trim() || undefined,
          authPassword: el.hysAuth?.value.trim() || undefined,
          password: el.hysAuth?.value.trim() || undefined,
          obfsType: el.hysObfs?.value || 'salamander',
          obfsPassword: el.hysObfsPass?.value.trim() || undefined,
          sni: el.hysSni?.value.trim() || undefined,
          udpIntervalSec: Number(el.hysInterval?.value || 15),
          udpBufferKb: Number(el.hysBuffer?.value || 256),
          udpMtu: Number(el.hysMtu?.value || 1400),
          upMbps: Number(el.hysUp?.value || 30),
          downMbps: Number(el.hysDown?.value || 100),
        }),
      });
      const copyOut = res.config
        ? protocolMode === 'zivpn'
          ? formatZivpnCopyBlock(res.config)
          : formatSocksTunnelCopyBlock(res.config)
        : res.config?.uri;
      if (copyOut) {
        if (el.udpCreatedPreviewTitle) {
          el.udpCreatedPreviewTitle.textContent =
            protocolMode === 'zivpn'
              ? 'Configuration ZIVPN prête à copier'
              : 'Paramètres UDP Request (Custom server) prêts à copier';
        }
        if (el.udpCreatedPreviewPre) {
          el.udpCreatedPreviewPre.textContent = copyOut;
        }
        if (el.udpCreatedPreview) {
          el.udpCreatedPreview.hidden = false;
        }
        await copyText(copyOut);
      }
      showToast(
        protocolMode === 'zivpn'
          ? 'Tunnel ZIVPN créé et copié'
          : 'Utilisateur UDP Request créé et copié'
      );
      await refreshState();
      scheduleFirestoreAdminBackup();
    } catch (err) {
      showAlert('Génération UDP', err.message, true);
    }
  });

  // --- Consommation de données cumulée (/api/usage) ---
  function renderUsageView(data) {
    if (!data) return;
    usageListCache = data;
    const isAdmin = currentUser?.role === 'admin';
    const canManageQuota = isAdmin || currentUser?.role === 'adjoint';
    const s = data.summary || {};
    const list = Array.isArray(data.accounts) ? data.accounts.slice() : [];

    const liveDl = Number(s.totalDownloadMbps || 0);
    const liveUl = Number(s.totalUploadMbps || 0);
    if (el.usageKpiTotal) el.usageKpiTotal.textContent = formatBytes(s.totalBytes || 0);
    if (el.usageKpiRxTxSub) el.usageKpiRxTxSub.textContent = `↓ ${formatBytes(s.totalRx || 0)} / ↑ ${formatBytes(s.totalTx || 0)}`;
    if (el.usageKpiToday) el.usageKpiToday.textContent = formatBytes(s.todayBytes || 0);
    if (el.usageKpiTzSub) el.usageKpiTzSub.textContent = `Fuseau : ${s.timeZone || 'UTC'}`;
    if (el.usageKpiMonth) el.usageKpiMonth.textContent = formatBytes(s.monthBytes || 0);
    if (el.usageKpiOnlineSub) {
      el.usageKpiOnlineSub.textContent = `${s.onlineCount || 0} connecté(s) · ↓${liveDl.toFixed(2)} / ↑${liveUl.toFixed(2)} Mbps`;
    }
    if (el.usageKpiAccounts) el.usageKpiAccounts.textContent = String(s.accountsCount ?? list.length);
    if (el.usageKpiBlockedSub) el.usageKpiBlockedSub.textContent = `${s.blockedCount || 0} bloqué(s)`;

    if (el.usageTop5Grid) {
      const top5 = Array.isArray(s.top5) ? s.top5 : list.slice(0, 5);
      if (!top5.length) {
        el.usageTop5Grid.innerHTML = '<div class="muted-meta">Aucune donnée de consommation disponible.</div>';
      } else {
        el.usageTop5Grid.innerHTML = top5
          .map((t, idx) => {
            const dot = t.status === 'CONNECTÉ' ? '🟢' : '🔴';
            return `
              <div class="usage-top5-card" data-usage-open="${escapeHtml(t.user)}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong style="font-size:0.84rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">#${idx + 1} ${dot} ${escapeHtml(t.user)}</strong>
                </div>
                <div class="tabular-nums" style="font-size:1.05rem;font-weight:700;margin-top:4px;">${escapeHtml(formatBytes(t.totalBytes || 0))}</div>
                <div class="muted-meta tabular-nums">Auj. ${escapeHtml(formatBytes(t.todayBytes || 0))} · Mois ${escapeHtml(formatBytes(t.monthBytes || 0))}</div>
              </div>
            `;
          })
          .join('');
        el.usageTop5Grid.querySelectorAll('[data-usage-open]').forEach((card) => {
          card.addEventListener('click', () => {
            const target = card.getAttribute('data-usage-open');
            if (target) void loadUsageDetail(target);
          });
        });
      }
    }

    let filtered = list;
    const q = usageSearchQuery.trim().toLowerCase();
    if (q) {
      filtered = filtered.filter((a) => String(a.user || '').toLowerCase().includes(q));
    }
    if (usageFilter === 'connected') {
      filtered = filtered.filter((a) => a.status === 'CONNECTÉ');
    } else if (usageFilter === 'warn') {
      filtered = filtered.filter((a) => a.quotaPct != null && a.quotaPct >= 80 && a.quotaPct < 100);
    } else if (usageFilter === 'exceeded') {
      filtered = filtered.filter((a) => a.quotaPct != null && a.quotaPct >= 100);
    } else if (usageFilter === 'blocked') {
      filtered = filtered.filter((a) => a.blocked);
    }

    filtered.sort((a, b) => {
      if (usageSortBy === 'today') return (b.todayBytes || 0) - (a.todayBytes || 0);
      if (usageSortBy === 'month') return (b.monthBytes || 0) - (a.monthBytes || 0);
      if (usageSortBy === 'quota') return (b.quotaPct ?? -1) - (a.quotaPct ?? -1);
      if (usageSortBy === 'user') return String(a.user || '').localeCompare(String(b.user || ''));
      return (b.totalBytes || 0) - (a.totalBytes || 0);
    });

    if (el.usageAccountsTbody) {
      if (!filtered.length) {
        el.usageAccountsTbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Aucun compte ne correspond aux filtres.</td></tr>';
      } else {
        const periodMap = { total: 'Total', daily: 'Jour', monthly: 'Mois' };
        el.usageAccountsTbody.innerHTML = filtered
          .map((a) => {
            const stIcon = a.blocked ? '⛔' : a.status === 'CONNECTÉ' ? '🟢' : '🔴';
            const pct = a.quotaPct != null ? Number(a.quotaPct) : null;
            const barPct = pct != null ? Math.min(100, Math.max(0, pct)) : 0;
            const quotaCls = pct == null ? '' : pct >= 100 || a.blocked ? 'danger' : pct >= 80 ? 'warn' : 'ok';
            const badgeCls = pct == null ? 'badge-role' : pct >= 100 || a.blocked ? 'sup-badge usage-badge-danger' : pct >= 80 ? 'sup-badge usage-badge-warn' : 'sup-badge usage-badge-ok';
            const quotaLabel = a.quotaBytes > 0
              ? `${formatBytes(a.quotaBytes)} (${periodMap[a.quotaPeriod] || 'Total'}) · ${pct}%`
              : 'Illimité';
            const sinceStr = a.since ? new Date(a.since * 1000).toLocaleDateString('fr-FR') : '—';
            const limitMbCurrent = a.quotaBytes > 0 ? Math.round(a.quotaBytes / 1048576) : 0;
            const liveRateHtml = a.status === 'CONNECTÉ'
              ? `<div class="muted-meta" style="color:#4ade80;">⚡ ↓${Number(a.downloadMbps || 0).toFixed(2)} / ↑${Number(a.uploadMbps || 0).toFixed(2)} Mbps</div>`
              : '';
            return `
              <tr>
                <td>
                  <strong>${stIcon} ${escapeHtml(a.user)}</strong>
                  <div class="muted-meta">${escapeHtml(a.ownerName || 'admin')}${a.blocked ? ' · BLOQUÉ' : ''}</div>
                  ${liveRateHtml}
                </td>
                <td class="num tabular-nums">
                  <strong>${escapeHtml(formatBytes(a.totalBytes || 0))}</strong>
                  <div class="muted-meta">↓ ${escapeHtml(formatBytes(a.totalRx || 0))} · ↑ ${escapeHtml(formatBytes(a.totalTx || 0))}</div>
                </td>
                <td class="num tabular-nums">${escapeHtml(formatBytes(a.todayBytes || 0))}</td>
                <td class="num tabular-nums">${escapeHtml(formatBytes(a.monthBytes || 0))}</td>
                <td class="tabular-nums">
                  <span class="${badgeCls}">${escapeHtml(quotaLabel)}</span>
                  ${a.quotaBytes > 0 ? `<div class="quota-bar-wrap"><div class="quota-bar-fill ${quotaCls}" style="width:${barPct}%"></div></div>` : ''}
                </td>
                <td class="tabular-nums">${escapeHtml(sinceStr)}</td>
                <td>
                  <div class="btn-group">
                    <button class="btn-ghost" type="button" data-usage-detail="${escapeHtml(a.user)}">Détails</button>
                    ${canManageQuota ? `<button class="btn-ghost" type="button" data-usage-quota="${escapeHtml(a.user)}" data-usage-mb="${limitMbCurrent}" data-usage-period="${escapeHtml(a.quotaPeriod || 'total')}">Quota</button>` : ''}
                    ${isAdmin ? `<button class="btn-ghost" type="button" data-usage-reset="${escapeHtml(a.user)}">Reset</button>` : ''}
                  </div>
                </td>
              </tr>
            `;
          })
          .join('');

        el.usageAccountsTbody.querySelectorAll('[data-usage-detail]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-usage-detail');
            if (target) void loadUsageDetail(target);
          });
        });

        el.usageAccountsTbody.querySelectorAll('[data-usage-quota]').forEach((btn) => {
          btn.addEventListener('click', () => {
            openUsageQuotaEditor(
              btn.getAttribute('data-usage-quota') || '',
              Number(btn.getAttribute('data-usage-mb') || 0),
              btn.getAttribute('data-usage-period') || 'total'
            );
          });
        });

        el.usageAccountsTbody.querySelectorAll('[data-usage-reset]').forEach((btn) => {
          btn.addEventListener('click', () => {
            openUsageResetConfirm(btn.getAttribute('data-usage-reset') || '');
          });
        });
      }
    }
  }

  function openUsageQuotaEditor(username, currentMb, period) {
    if (!username) return;
    usageQuotaTargetUser = username;
    if (el.usageQuotaTargetLabel) el.usageQuotaTargetLabel.textContent = `Compte : ${username}`;
    if (el.usageQuotaMbInput) el.usageQuotaMbInput.value = String(currentMb || 0);
    if (el.usageQuotaPeriodSelect) el.usageQuotaPeriodSelect.value = period || 'total';
    if (el.usageQuotaBar) {
      el.usageQuotaBar.hidden = false;
      el.usageQuotaMbInput?.focus();
    }
  }

  function openUsageResetConfirm(username) {
    if (!username) return;
    usageResetTargetUser = username;
    if (el.usageResetTargetLabel) {
      el.usageResetTargetLabel.textContent = `Remettre à zéro « ${username} » ? Total, aujourd’hui, ce mois et sessions seront réinitialisés à 0.`;
    }
    if (el.usageResetBar) el.usageResetBar.hidden = false;
  }

  function renderUsage30dChart(daily) {
    const svg = el.usageChart30dSvg;
    if (!svg) return;
    const rows = Array.isArray(daily) ? daily : [];
    if (!rows.length) {
      svg.innerHTML = '<text x="340" y="105" text-anchor="middle" fill="#64748b" font-size="13">Aucune donnée sur les 30 derniers jours</text>';
      return;
    }
    const W = 680;
    const H = 210;
    const padL = 64;
    const padR = 14;
    const padT = 16;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = Math.max(1024, ...rows.map((d) => Number(d.total || 0)));

    const ticks = [0, Math.round(maxVal / 2), maxVal];
    const grid = ticks
      .map((val) => {
        const y = padT + plotH - (val / maxVal) * plotH;
        return `
          <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-dasharray="3 3" />
          <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10" font-family="JetBrains Mono">${escapeHtml(formatBytes(val))}</text>
        `;
      })
      .join('');

    const step = plotW / rows.length;
    const barW = Math.max(4, step * 0.65);
    const bars = rows
      .map((d, i) => {
        const rx = Number(d.rx || 0);
        const tx = Number(d.tx || 0);
        const total = rx + tx;
        const x = padL + i * step + (step - barW) / 2;
        const totalH = (total / maxVal) * plotH;
        const rxH = total > 0 ? (rx / total) * totalH : 0;
        const txH = Math.max(0, totalH - rxH);
        const yTx = padT + plotH - totalH;
        const yRx = padT + plotH - rxH;
        const showLabel = i === 0 || i === rows.length - 1 || i % 5 === 0;
        const lbl = showLabel
          ? `<text x="${(x + barW / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#94a3b8" font-size="10" font-family="JetBrains Mono">${escapeHtml(String(d.date || '').slice(5))}</text>`
          : '';
        return `
          <g>
            <title>${escapeHtml(d.date)} · Total ${escapeHtml(formatBytes(total))} (↓ ${escapeHtml(formatBytes(rx))} · ↑ ${escapeHtml(formatBytes(tx))})</title>
            ${txH > 0 ? `<rect x="${x.toFixed(1)}" y="${yTx.toFixed(1)}" width="${barW.toFixed(1)}" height="${txH.toFixed(1)}" rx="1.5" fill="#818cf8" />` : ''}
            ${rxH > 0 ? `<rect x="${x.toFixed(1)}" y="${yRx.toFixed(1)}" width="${barW.toFixed(1)}" height="${rxH.toFixed(1)}" rx="1.5" fill="#38bdf8" />` : ''}
            <rect x="${x.toFixed(1)}" y="${padT}" width="${barW.toFixed(1)}" height="${plotH}" fill="transparent" />
            ${lbl}
          </g>
        `;
      })
      .join('');

    svg.innerHTML = `${grid}${bars}`;
  }

  async function loadUsageDetail(username) {
    if (!username) return;
    usageSelectedUser = username;
    const detail = await api(`/api/usage/${encodeURIComponent(username)}`);
    if (!detail || !detail.account) return;
    const a = detail.account;
    const isAdmin = currentUser?.role === 'admin';
    const canManageQuota = isAdmin || currentUser?.role === 'adjoint';
    if (el.usageDetailPanel) el.usageDetailPanel.hidden = false;
    if (el.usageDetailTitle) el.usageDetailTitle.textContent = `Détails — ${a.user}`;
    if (el.usageDetailMeta) {
      const sinceStr = a.since ? new Date(a.since * 1000).toLocaleDateString('fr-FR') : '—';
      el.usageDetailMeta.textContent = `Total ${formatBytes(a.totalBytes)} · Aujourd’hui ${formatBytes(a.todayBytes)} · Ce mois ${formatBytes(a.monthBytes)} · Depuis le ${sinceStr}`;
    }
    if (el.btnUsageDetailQuota) el.btnUsageDetailQuota.hidden = !canManageQuota;
    if (el.btnUsageDetailReset) el.btnUsageDetailReset.hidden = !isAdmin;

    renderUsage30dChart(detail.daily || []);

    if (el.usageMonthsTbody) {
      const months = Array.isArray(detail.monthly) ? detail.monthly.slice().reverse() : [];
      if (!months.length) {
        el.usageMonthsTbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Aucune donnée mensuelle.</td></tr>';
      } else {
        el.usageMonthsTbody.innerHTML = months
          .map(
            (m) => `
              <tr>
                <td class="tabular-nums"><strong>${escapeHtml(m.month)}</strong></td>
                <td class="num tabular-nums">${escapeHtml(formatBytes(m.rx || 0))}</td>
                <td class="num tabular-nums">${escapeHtml(formatBytes(m.tx || 0))}</td>
                <td class="num tabular-nums"><strong>${escapeHtml(formatBytes(m.total || 0))}</strong></td>
              </tr>
            `
          )
          .join('');
      }
    }

    if (el.usageSessionsTbody) {
      const sessions = Array.isArray(detail.sessions) ? detail.sessions : [];
      if (!sessions.length) {
        el.usageSessionsTbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Aucune session enregistrée.</td></tr>';
      } else {
        el.usageSessionsTbody.innerHTML = sessions
          .map((s) => {
            const dur = Math.max(0, Number(s.endedAt || s.startedAt || 0) - Number(s.startedAt || 0));
            const total = Number(s.rx || 0) + Number(s.tx || 0);
            const metaEngine = [s.host || '—', s.platform || '', s.engine || ''].filter(Boolean).join(' · ');
            return `
              <tr>
                <td class="tabular-nums">
                  <strong>${escapeHtml(s.sessionId)}</strong>
                  <div class="muted-meta">${escapeHtml(fmtDateTime(s.startedAt))}</div>
                </td>
                <td class="tabular-nums">
                  ${escapeHtml(metaEngine)}
                  ${s.remoteIp ? `<div class="muted-meta">IP ${escapeHtml(s.remoteIp)}</div>` : ''}
                </td>
                <td class="num tabular-nums">${escapeHtml(formatDuration(dur))}</td>
                <td class="num tabular-nums">
                  <strong>${escapeHtml(formatBytes(total))}</strong>
                  <div class="muted-meta">↓ ${escapeHtml(formatBytes(s.rx || 0))} / ↑ ${escapeHtml(formatBytes(s.tx || 0))}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }
  }

  async function loadUsageView() {
    if (!currentUser) return;
    const data = await api('/api/usage');
    renderUsageView(data);
    if (usageSelectedUser && el.usageDetailPanel && !el.usageDetailPanel.hidden) {
      await loadUsageDetail(usageSelectedUser).catch(() => {});
    }
  }

  el.btnUsageRefresh?.addEventListener('click', async () => {
    try {
      await loadUsageView();
      showToast('Consommation actualisée');
    } catch (err) {
      showAlert('Consommation', err.message, true);
    }
  });

  el.btnUsageExport?.addEventListener('click', () => {
    void downloadAuthenticated('/api/usage/export.csv', 'consommation_comptes.csv');
  });

  el.usageSearch?.addEventListener('input', () => {
    usageSearchQuery = el.usageSearch.value || '';
    if (usageListCache) renderUsageView(usageListCache);
  });

  el.usageSort?.addEventListener('change', () => {
    usageSortBy = el.usageSort.value || 'total';
    if (usageListCache) renderUsageView(usageListCache);
  });

  el.usageFilterGroup?.querySelectorAll('[data-usage-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      usageFilter = btn.getAttribute('data-usage-filter') || 'all';
      el.usageFilterGroup.querySelectorAll('[data-usage-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      if (usageListCache) renderUsageView(usageListCache);
    });
  });

  el.btnUsageDetailClose?.addEventListener('click', () => {
    usageSelectedUser = '';
    if (el.usageDetailPanel) el.usageDetailPanel.hidden = true;
  });

  el.btnUsageDetailQuota?.addEventListener('click', () => {
    const acc = usageListCache?.accounts?.find((a) => a.user === usageSelectedUser);
    const mb = acc && acc.quotaBytes > 0 ? Math.round(acc.quotaBytes / 1048576) : 0;
    openUsageQuotaEditor(usageSelectedUser, mb, acc?.quotaPeriod || 'total');
  });

  el.btnUsageDetailReset?.addEventListener('click', () => {
    openUsageResetConfirm(usageSelectedUser);
  });

  el.btnUsageQuotaCancel?.addEventListener('click', () => {
    usageQuotaTargetUser = '';
    if (el.usageQuotaBar) el.usageQuotaBar.hidden = true;
  });

  el.usageQuotaBar?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!usageQuotaTargetUser) return;
    const limitMb = Math.max(0, Number(el.usageQuotaMbInput?.value || 0));
    const period = el.usageQuotaPeriodSelect?.value || 'total';
    try {
      await api(`/api/usage/${encodeURIComponent(usageQuotaTargetUser)}/quota`, {
        method: 'POST',
        body: JSON.stringify({ limitMb, period }),
      });
      showToast(limitMb > 0 ? `Quota ${usageQuotaTargetUser} : ${limitMb} Mo (${period})` : `Quota ${usageQuotaTargetUser} : Illimité`);
      usageQuotaTargetUser = '';
      if (el.usageQuotaBar) el.usageQuotaBar.hidden = true;
      await loadUsageView();
    } catch (err) {
      showAlert('Quota impossible', err.message, true);
    }
  });

  el.btnUsageResetCancel?.addEventListener('click', () => {
    usageResetTargetUser = '';
    if (el.usageResetBar) el.usageResetBar.hidden = true;
  });

  el.btnUsageResetConfirm?.addEventListener('click', async () => {
    if (!usageResetTargetUser) return;
    const target = usageResetTargetUser;
    try {
      await api(`/api/usage/${encodeURIComponent(target)}/reset`, { method: 'POST' });
      showToast(`Compteurs remis à zéro pour ${target}`);
      usageResetTargetUser = '';
      if (el.usageResetBar) el.usageResetBar.hidden = true;
      await loadUsageView();
    } catch (err) {
      showAlert('Remise à zéro impossible', err.message, true);
    }
  });

  function connectLogsWebSocket() {
    if (!currentUser && !ybToken) return;
    if (logsWs && (logsWs.readyState === WebSocket.OPEN || logsWs.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/logs`);
    logsWs = ws;
    ws.onopen = () => {
      if (ybToken) {
        try {
          ws.send(JSON.stringify({ type: 'auth', token: ybToken }));
        } catch {
          // ignore
        }
      }
    };
    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'log') {
          appendLogLine(payload);
          if (payload.runner) {
            stateCache.runner = payload.runner;
            renderRunner();
          }
          if (!payload.runner?.running) {
            refreshState().catch(() => {});
          }
        } else if (payload.type === 'supervision_update') {
          if (currentUser && currentUser.role !== 'public') {
            refreshSupervision().catch(() => {});
          }
          if (currentUser && activeView === 'usage') {
            loadUsageView().catch(() => {});
          }
        }
      } catch {
        // Ignore
      }
    };
    ws.onclose = () => {
      if (logsWs === ws) logsWs = null;
      if (currentUser || ybToken) {
        if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
        wsReconnectTimer = setTimeout(connectLogsWebSocket, 3000);
      }
    };
  }

  function safeGithubHttpsUrl(url) {
    try {
      const u = new URL(String(url || ''));
      if (u.protocol === 'https:' && u.hostname === 'github.com') return u.href;
    } catch {
      // ignore
    }
    return '';
  }

  function formatBytesCompact(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '0 o';
    if (n < 1048576) return `${(n / 1024).toFixed(1)} Ko`;
    return `${(n / 1048576).toFixed(1)} Mo`;
  }

  function formatGhStatusLabel(status, conclusion) {
    if (status === 'completed') {
      if (conclusion === 'success') return 'Réussi';
      if (conclusion === 'failure') return 'Échoué';
      if (conclusion === 'cancelled') return 'Annulé';
      return conclusion || 'Terminé';
    }
    if (status === 'in_progress') return 'Compilation en cours...';
    if (status === 'queued' || status === 'waiting') return 'En file d’attente...';
    return status || '—';
  }

  function scheduleGhPoll(shouldPoll) {
    if (ghPollTimer) {
      clearTimeout(ghPollTimer);
      ghPollTimer = null;
    }
    if (shouldPoll && currentUser?.role === 'admin') {
      const delay = activeView === 'mobilebuild' ? 6000 : 15000;
      ghPollTimer = setTimeout(() => {
        if (currentUser?.role === 'admin') {
          loadGithubBuildStatus({ silent: true }).catch(() => {});
        }
      }, delay);
    }
  }

  function renderGithubBuildPanel() {
    const data = ghBuildCache;
    if (!data || !el.ghStatusTitle) return;

    if (el.ghTokenBadge) {
      el.ghTokenBadge.textContent = data.hasToken
        ? `Enregistré (${data.tokenPreview || '••••'})`
        : 'Aucun token';
    }
    if (el.btnGhClearToken) {
      el.btnGhClearToken.hidden = !data.hasToken || data.tokenSource === 'env';
    }
    if (el.ghOwnerInput && !el.ghOwnerInput.matches(':focus') && data.owner) {
      el.ghOwnerInput.value = data.owner;
    }
    if (el.ghRepoInput && !el.ghRepoInput.matches(':focus') && data.repo) {
      el.ghRepoInput.value = data.repo;
    }
    if (el.ghBranchInput && !el.ghBranchInput.matches(':focus') && data.branch) {
      el.ghBranchInput.value = data.branch;
    }
    if (el.ghApiUrlInput && !el.ghApiUrlInput.matches(':focus')) {
      el.ghApiUrlInput.value = data.apiUrl || window.location.origin;
    }

    if (data.error) {
      el.ghStatusTitle.textContent = 'Erreur de communication GitHub';
      if (el.ghStatusDetail) el.ghStatusDetail.textContent = data.error;
    } else if (!data.configured) {
      el.ghStatusTitle.textContent = 'Configuration GitHub requise';
      if (el.ghStatusDetail) {
        el.ghStatusDetail.textContent =
          'Collez votre Personal Access Token GitHub (permissions repo + workflow), puis cliquez sur Enregistrer.';
      }
    } else {
      el.ghStatusTitle.textContent = `Connecté : ${data.owner}/${data.repo} (${data.branch})`;
      if (el.ghStatusDetail) {
        el.ghStatusDetail.textContent = data.lastPushedAt
          ? `Dernière synchronisation : ${new Date(data.lastPushedAt).toLocaleString('fr-FR')}`
          : 'Prêt : cliquez sur "Envoyer & Compiler l’APK" pour lancer la génération complète.';
      }
    }

    const runs = Array.isArray(data.runs) ? data.runs : [];
    const latest = runs[0] || null;
    const isRunning = Boolean(latest && latest.status !== 'completed');
    scheduleGhPoll(isRunning);

    if (el.btnGhTrigger) {
      el.btnGhTrigger.disabled = !data.hasToken;
    }

    if (el.ghRunMeta) {
      if (!latest) {
        el.ghRunMeta.textContent = data.configured
          ? 'Aucun build détecté sur ce dépôt. Cliquez sur "Envoyer & Compiler l’APK".'
          : 'Aucun build lancé pour le moment.';
      } else {
        el.ghRunMeta.textContent = `Build #${latest.runNumber} · ${formatGhStatusLabel(
          latest.status,
          latest.conclusion
        )} · Déclenché le ${new Date(latest.createdAt).toLocaleString('fr-FR')}`;
      }
    }

    if (el.ghOpenActionsLink) {
      const safeLink = safeGithubHttpsUrl(latest?.htmlUrl || (data.repoUrl ? `${data.repoUrl}/actions` : ''));
      el.ghOpenActionsLink.hidden = !safeLink;
      if (safeLink) el.ghOpenActionsLink.href = safeLink;
    }

    // Artifacts download buttons
    const artifacts = Array.isArray(latest?.artifacts) ? latest.artifacts.filter((a) => !a.expired) : [];
    if (el.ghArtifactsBox && el.ghArtifactsButtons) {
      const activeDownload = Boolean(el.ghArtifactsButtons.querySelector('[data-downloading="1"]'));
      if (!artifacts.length) {
        el.ghArtifactsBox.hidden = true;
        el.ghArtifactsButtons.innerHTML = '';
      } else if (!activeDownload) {
        el.ghArtifactsBox.hidden = false;
        const buttonsHtml = [];
        for (const art of artifacts) {
          const files = Array.isArray(art.files) ? art.files : [];
          for (const f of files) {
            const isReleaseApk = f.filename === 'YoungBoyVPN-release.apk';
            buttonsHtml.push(
              `<button type="button" class="btn ${isReleaseApk ? 'btn-primary' : 'btn-secondary'} btn-sm" data-gh-run="${escapeHtml(
                String(latest.id)
              )}" data-gh-art="${escapeHtml(String(art.id))}" data-gh-file="${escapeHtml(
                f.filename
              )}" data-filename="${escapeHtml(f.filename)}">${escapeHtml(f.label)}</button>`
            );
          }
          buttonsHtml.push(
            `<button type="button" class="btn btn-ghost btn-sm" data-gh-run="${escapeHtml(
              String(latest.id)
            )}" data-gh-art="${escapeHtml(String(art.id))}" data-gh-file="" data-filename="${escapeHtml(
              art.name
            )}.zip">ZIP ${escapeHtml(art.name)} (${escapeHtml(formatBytesCompact(art.sizeInBytes))})</button>`
          );
        }
        el.ghArtifactsButtons.innerHTML = buttonsHtml.join('');
      }
    }

    // Jobs list
    if (el.ghJobsList) {
      const jobs = Array.isArray(latest?.jobs) ? latest.jobs : [];
      if (!jobs.length) {
        el.ghJobsList.innerHTML = '';
      } else {
        el.ghJobsList.innerHTML = jobs
          .map((j) => {
            const label = formatGhStatusLabel(j.status, j.conclusion);
            const pct = j.stepsTotal > 0 ? Math.round((j.stepsCompleted / j.stepsTotal) * 100) : 0;
            const stepLine = j.currentStep ? `Étape : ${j.currentStep} (${j.stepsCompleted}/${j.stepsTotal})` : label;
            return `<div class="summary-callout" style="margin:0;">
              <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <strong>${escapeHtml(j.name)}</strong>
                <span class="muted-meta">${escapeHtml(label)} · ${pct}%</span>
              </div>
              <div class="muted-meta" style="margin-top:4px;">${escapeHtml(stepLine)}</div>
            </div>`;
          })
          .join('');
      }
    }

    // Recent runs table
    if (el.ghRunsTbody) {
      if (!runs.length) {
        el.ghRunsTbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Aucun historique de compilation.</td></tr>';
      } else {
        el.ghRunsTbody.innerHTML = runs
          .map((r) => {
            const link = safeGithubHttpsUrl(r.htmlUrl);
            const linkCell = link
              ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>`
              : '—';
            return `<tr>
              <td>#${escapeHtml(String(r.runNumber || r.id))}</td>
              <td>${escapeHtml(formatGhStatusLabel(r.status, r.conclusion))}</td>
              <td>${escapeHtml(r.conclusion || (r.status === 'completed' ? 'OK' : 'En cours'))}</td>
              <td>${escapeHtml(new Date(r.createdAt).toLocaleString('fr-FR'))}</td>
              <td>${linkCell}</td>
            </tr>`;
          })
          .join('');
      }
    }
  }

  async function loadGithubBuildStatus(opts = {}) {
    if (currentUser?.role !== 'admin') return;
    try {
      const data = await api('/api/github-build/status');
      ghBuildCache = data;
      renderGithubBuildPanel();
    } catch (err) {
      if (!opts.silent) {
        showAlert('Build Mobile', err.message, true);
      }
    }
  }

  el.ghBuildForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!el.btnGhSave) return;
    const prevText = el.btnGhSave.textContent;
    el.btnGhSave.disabled = true;
    el.btnGhSave.textContent = 'Vérification GitHub...';
    try {
      const res = await api('/api/github-build/config', {
        method: 'POST',
        body: JSON.stringify({
          token: String(el.ghTokenInput?.value || '').trim() || undefined,
          owner: String(el.ghOwnerInput?.value || '').trim(),
          repo: String(el.ghRepoInput?.value || 'youngboy-vpn').trim(),
          branch: String(el.ghBranchInput?.value || 'main').trim(),
          apiUrl: String(el.ghApiUrlInput?.value || '').trim(),
        }),
      });
      if (el.ghTokenInput) el.ghTokenInput.value = '';
      if (res.scopeWarning) {
        showAlert('Attention permissions GitHub', res.scopeWarning, true);
      } else {
        showToast(`Connecté à GitHub (${res.githubUser || res.owner}/${res.repo})`);
      }
      await loadGithubBuildStatus({ silent: true });
    } catch (err) {
      showAlert('Configuration GitHub', err.message, true);
    } finally {
      el.btnGhSave.disabled = false;
      el.btnGhSave.textContent = prevText;
    }
  });

  el.btnGhClearToken?.addEventListener('click', async () => {
    try {
      await api('/api/github-build/config', {
        method: 'POST',
        body: JSON.stringify({ clearToken: true }),
      });
      if (el.ghTokenInput) el.ghTokenInput.value = '';
      showToast('Token GitHub supprimé');
      await loadGithubBuildStatus({ silent: true });
    } catch (err) {
      showAlert('Suppression token', err.message, true);
    }
  });

  el.btnGhRefresh?.addEventListener('click', () => {
    void loadGithubBuildStatus();
  });

  el.btnGhTrigger?.addEventListener('click', async () => {
    if (!el.btnGhTrigger) return;
    const prevText = el.btnGhTrigger.textContent;
    el.btnGhTrigger.disabled = true;
    el.btnGhTrigger.textContent = 'Envoi & déclenchement...';
    try {
      const apiUrl = String(el.ghApiUrlInput?.value || window.location.origin).trim();
      const res = await api('/api/github-build/trigger', {
        method: 'POST',
        body: JSON.stringify({ apiUrl }),
      });
      showToast(
        `Compilation lancée sur ${res.owner}/${res.repo} (${res.pushedFiles} fichiers synchronisés)`
      );
      await loadGithubBuildStatus({ silent: true });
    } catch (err) {
      showAlert('Lancement compilation impossible', err.message, true);
    } finally {
      el.btnGhTrigger.disabled = false;
      el.btnGhTrigger.textContent = prevText;
    }
  });

  // --- VLESS WebSocket (Xray / V2Ray) Panel ---
  let vwsCache = null;
  let vwsActiveTab = 'client';

  function formatVwsBytes(n) {
    const num = Number(n) || 0;
    if (num >= 1024 * 1024 * 1024) return `${(num / (1024 * 1024 * 1024)).toFixed(2)} Go`;
    if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} Mo`;
    if (num >= 1024) return `${(num / 1024).toFixed(1)} Ko`;
    return `${num} o`;
  }

  function renderVwsOutput() {
    const outEl = $('#vws-output');
    if (!outEl || !vwsCache) return;
    if (vwsActiveTab === 'uri') {
      outEl.value = vwsCache.uri || '';
    } else if (vwsActiveTab === 'server') {
      outEl.value = JSON.stringify(vwsCache.serverJson || {}, null, 2);
    } else {
      outEl.value = JSON.stringify(vwsCache.clientJson || {}, null, 2);
    }
    document.querySelectorAll('[data-vws-tab]').forEach((btn) => {
      const isAct = btn.getAttribute('data-vws-tab') === vwsActiveTab;
      btn.className = isAct ? 'btn btn-secondary btn-sm' : 'btn btn-ghost btn-sm';
    });
  }

  function readVwsFormValues() {
    return {
      remarks: String($('#vws-remarks')?.value || 'YoungBoy_VLESS').trim(),
      address: String($('#vws-address')?.value || 'firebaseremoteconfig.googleapis.com').trim(),
      port: Number($('#vws-port')?.value || 443),
      sni: String($('#vws-sni')?.value || 'ws.batch.com').trim(),
      wsHost: String($('#vws-host')?.value || window.location.hostname).trim(),
      wsPath: String($('#vws-path')?.value || '/ybws').trim(),
      uuid: String($('#vws-uuid')?.value || '').trim(),
      allowInsecure: ($('#vws-insecure')?.value || 'true') === 'true',
    };
  }

  function fillVwsFormValues(preset) {
    if (!preset) return;
    if ($('#vws-remarks')) $('#vws-remarks').value = preset.remarks || 'YoungBoy_VLESS';
    if ($('#vws-address')) $('#vws-address').value = preset.address || 'firebaseremoteconfig.googleapis.com';
    if ($('#vws-port')) $('#vws-port').value = String(preset.port || 443);
    if ($('#vws-sni')) $('#vws-sni').value = preset.sni || 'ws.batch.com';
    const curHost = window.location.hostname || '';
    const curIsPublic = Boolean(curHost) && curHost !== 'localhost' && !curHost.startsWith('127.') && !curHost.startsWith('ais-dev-');
    const presetHost = preset.wsHost || '';
    const presetIsPreview = !presetHost || presetHost === 'votre-domaine.example.com' || presetHost.startsWith('ais-dev-') || presetHost.startsWith('ais-pre-');
    if ($('#vws-host')) $('#vws-host').value = (curIsPublic && presetIsPreview) ? curHost : (presetHost || curHost);
    if ($('#vws-current-host-hint') && curHost) {
      $('#vws-current-host-hint').textContent = `Site actuel : ${curHost}`;
    }
    if ($('#vws-path')) $('#vws-path').value = preset.wsPath || '/ybws';
    if ($('#vws-uuid')) $('#vws-uuid').value = preset.uuid || '';
    if ($('#vws-insecure')) $('#vws-insecure').value = preset.allowInsecure === false ? 'false' : 'true';
  }

  function renderVwsPanel(data) {
    const card = $('#vless-ws-card');
    if (card) card.hidden = currentUser?.role !== 'admin';
    if (!data || currentUser?.role !== 'admin') return;
    vwsCache = data;
    const summary = $('#vws-meta-summary');
    const accs = Array.isArray(data.accounts) ? data.accounts : [];
    if (summary) {
      summary.textContent = `${accs.filter((a) => a.enabled).length}/${accs.length} accès WebSocket actif(s) · Connexions live : ${data.activeConnections || 0}`;
    }
    fillVwsFormValues(data.preset);
    renderVwsOutput();

    const tbody = $('#vws-accounts-tbody');
    if (!tbody) return;
    if (!accs.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Aucun compte VLESS WebSocket créé.</td></tr>';
      return;
    }
    tbody.innerHTML = accs
      .map((a) => {
        const shortUuid = a.uuid ? `${a.uuid.slice(0, 8)}…${a.uuid.slice(-4)}` : '—';
        const exp = a.expiresAt ? new Date(a.expiresAt).toLocaleDateString('fr-FR') : 'Illimité';
        const expired = a.expiresAt && Date.parse(a.expiresAt) <= Date.now();
        const statusCls = !a.enabled || expired ? 'status-err' : 'status-ok';
        const statusTxt = expired ? 'Expiré' : a.enabled ? `Actif (${exp})` : 'Désactivé';
        return `
          <tr>
            <td><strong>${escapeHtml(a.label)}</strong></td>
            <td class="mono">${escapeHtml(a.wsPath)}</td>
            <td class="mono">${escapeHtml(shortUuid)}</td>
            <td><span class="status-text ${statusCls}">${escapeHtml(statusTxt)}</span></td>
            <td class="tabular-nums">↓ ${escapeHtml(formatVwsBytes(a.bytesDown))} / ↑ ${escapeHtml(formatVwsBytes(a.bytesUp))}</td>
            <td>
              <div class="btn-group">
                <button type="button" class="btn-ghost" data-vws-use="${escapeHtml(a.id)}">Charger</button>
                <button type="button" class="btn-ghost" data-vws-toggle="${escapeHtml(a.id)}" data-vws-next="${a.enabled ? '0' : '1'}">${a.enabled ? 'Pause' : 'Activer'}</button>
                <button type="button" class="btn-ghost" data-vws-del="${escapeHtml(a.id)}">Supprimer</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-vws-use]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const acc = accs.find((x) => x.id === btn.getAttribute('data-vws-use'));
        if (!acc) return;
        if ($('#vws-uuid')) $('#vws-uuid').value = acc.uuid;
        if ($('#vws-path')) $('#vws-path').value = acc.wsPath;
        if ($('#vws-remarks')) $('#vws-remarks').value = acc.label;
        await runVwsGenerate(false);
      });
    });

    tbody.querySelectorAll('[data-vws-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-vws-toggle');
        const next = btn.getAttribute('data-vws-next') === '1';
        try {
          await api(`/api/vless-ws/accounts/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ enabled: next }),
          });
          await loadVlessWsPanel();
        } catch (err) {
          showAlert('Erreur VLESS WS', err.message, true);
        }
      });
    });

    tbody.querySelectorAll('[data-vws-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-vws-del');
        try {
          await api(`/api/vless-ws/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
          showToast('Compte VLESS WebSocket supprimé');
          await loadVlessWsPanel();
        } catch (err) {
          showAlert('Erreur suppression VLESS WS', err.message, true);
        }
      });
    });
  }

  async function loadVlessWsPanel() {
    if (currentUser?.role !== 'admin') return;
    const data = await api('/api/vless-ws/config');
    renderVwsPanel(data);
    renderTunnelsPanel(data);
  }

  function safeFileBase(name) {
    return (
      String(name || 'youngboy_config')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'youngboy_config'
    );
  }

  function renderTunnelsPanel(data) {
    if (!data || currentUser?.role !== 'admin') return;
    const accs = Array.isArray(data.accounts) ? data.accounts : [];
    const now = Date.now();
    let activeCount = 0;
    let totalDevices = 0;
    let totalBytes = 0;

    accs.forEach((a) => {
      const used = Number(a.bytesUp || 0) + Number(a.bytesDown || 0);
      totalBytes += used;
      totalDevices += Number(a.activeDevices || 0);
      const expired = a.expiresAt && Date.parse(a.expiresAt) <= now;
      const quotaHit = a.quotaBytes && a.quotaBytes > 0 && used >= a.quotaBytes;
      if (a.enabled && !expired && !quotaHit) activeCount += 1;
    });

    if ($('#tun-kpi-active')) $('#tun-kpi-active').textContent = String(activeCount);
    if ($('#tun-kpi-devices')) $('#tun-kpi-devices').textContent = String(totalDevices);
    if ($('#tun-kpi-traffic')) $('#tun-kpi-traffic').textContent = formatVwsBytes(totalBytes);

    const tbody = $('#tun-accounts-tbody');
    if (!tbody) return;
    if (!accs.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Aucune configuration NPV Tunnel / DarkTunnel créée.</td></tr>';
      return;
    }

    tbody.innerHTML = accs
      .map((a) => {
        const used = Number(a.bytesUp || 0) + Number(a.bytesDown || 0);
        const quotaTxt =
          a.quotaBytes && a.quotaBytes > 0
            ? `${formatVwsBytes(used)} / ${formatVwsBytes(a.quotaBytes)}`
            : `${formatVwsBytes(used)} / Illimité`;
        const devTxt =
          a.maxDevices && a.maxDevices > 0
            ? `${Number(a.activeDevices || 0)} / ${a.maxDevices}`
            : `${Number(a.activeDevices || 0)} / Illimité`;
        const expTxt = a.expiresAt ? new Date(a.expiresAt).toLocaleDateString('fr-FR') : 'Illimité';
        const expired = a.expiresAt && Date.parse(a.expiresAt) <= now;
        const quotaHit = a.quotaBytes && a.quotaBytes > 0 && used >= a.quotaBytes;
        const statusCls = !a.enabled || expired || quotaHit ? 'status-err' : 'status-ok';
        const statusTxt = expired
          ? 'Expiré'
          : quotaHit
            ? 'Quota atteint'
            : a.enabled
              ? 'Actif'
              : 'Désactivé';
        const fmtLabel = a.appFormat === 'dark' ? 'DarkTunnel' : a.appFormat === 'both' ? 'NPV + Dark' : 'NPV Tunnel';
        const fname = safeFileBase(a.label);
        const encId = encodeURIComponent(a.id);

        return `
          <tr>
            <td><strong>${escapeHtml(a.label)}</strong><div class="muted-meta">${escapeHtml(a.wsPath || '/ybws')}</div></td>
            <td>${escapeHtml(fmtLabel)}</td>
            <td>${escapeHtml(expTxt)}</td>
            <td class="tabular-nums">${escapeHtml(quotaTxt)}</td>
            <td class="tabular-nums">${escapeHtml(devTxt)}</td>
            <td><span class="status-text ${statusCls}">${escapeHtml(statusTxt)}</span></td>
            <td>
              <div class="btn-group" style="gap: 4px; flex-wrap: wrap;">
                <button type="button" class="btn btn-primary btn-sm" data-auth-dl="/api/vless-ws/accounts/${encId}/export?format=npvs" data-filename="${escapeHtml(fname)}.npvs">.npvs</button>
                <button type="button" class="btn btn-secondary btn-sm" data-auth-dl="/api/vless-ws/accounts/${encId}/export?format=dark" data-filename="${escapeHtml(fname)}.dark">.dark</button>
                <button type="button" class="btn btn-secondary btn-sm" data-auth-dl="/api/vless-ws/accounts/${encId}/export?format=json" data-filename="${escapeHtml(fname)}.json">.json</button>
                <button type="button" class="btn btn-ghost btn-sm" data-tun-copy-json="${escapeHtml(a.id)}">JSON</button>
                <button type="button" class="btn btn-ghost btn-sm" data-tun-copy-uri="${escapeHtml(a.id)}">vless://</button>
                <button type="button" class="btn btn-ghost btn-sm" data-tun-reset="${escapeHtml(a.id)}">RAZ</button>
                <button type="button" class="btn btn-ghost btn-sm" data-tun-toggle="${escapeHtml(a.id)}" data-tun-next="${a.enabled ? '0' : '1'}">${a.enabled ? 'Couper' : 'Activer'}</button>
                <button type="button" class="btn btn-danger btn-sm" data-tun-del="${escapeHtml(a.id)}">Suppr.</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-tun-copy-json]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-tun-copy-json');
        try {
          const resp = await fetch(`/api/vless-ws/accounts/${encodeURIComponent(id)}/export?format=json`, {
            headers: ybToken ? { Authorization: `Bearer ${ybToken}` } : {},
          });
          if (!resp.ok) throw new Error('Export JSON impossible');
          const txt = await resp.text();
          await copyText(txt, 'JSON NPV / V2Box copié');
        } catch (err) {
          showAlert('Copie JSON', err.message, true);
        }
      });
    });

    tbody.querySelectorAll('[data-tun-copy-uri]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-tun-copy-uri');
        try {
          const resp = await fetch(`/api/vless-ws/accounts/${encodeURIComponent(id)}/export?format=uri`, {
            headers: ybToken ? { Authorization: `Bearer ${ybToken}` } : {},
          });
          if (!resp.ok) throw new Error('Export URI impossible');
          const txt = await resp.text();
          await copyText(txt.trim(), 'Lien vless:// copié');
        } catch (err) {
          showAlert('Copie vless://', err.message, true);
        }
      });
    });

    tbody.querySelectorAll('[data-tun-reset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-tun-reset');
        try {
          await api(`/api/vless-ws/accounts/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ resetUsage: true }),
          });
          showToast('Quota consommé remis à zéro');
          await loadVlessWsPanel();
        } catch (err) {
          showAlert('RAZ Quota', err.message, true);
        }
      });
    });

    tbody.querySelectorAll('[data-tun-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-tun-toggle');
        const next = btn.getAttribute('data-tun-next') === '1';
        try {
          await api(`/api/vless-ws/accounts/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ enabled: next }),
          });
          await loadVlessWsPanel();
        } catch (err) {
          showAlert('Statut', err.message, true);
        }
      });
    });

    tbody.querySelectorAll('[data-tun-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-tun-del');
        try {
          await api(`/api/vless-ws/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
          showToast('Configuration supprimée');
          await loadVlessWsPanel();
        } catch (err) {
          showAlert('Suppression', err.message, true);
        }
      });
    });
  }

  async function runVwsGenerate(savePreset = true) {
    try {
      const payload = { ...readVwsFormValues(), savePreset };
      const res = await api('/api/vless-ws/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      vwsCache = { ...(vwsCache || {}), ...res };
      fillVwsFormValues(res.preset);
      renderVwsOutput();
      if (savePreset) showToast('Configuration VLESS WebSocket générée et enregistrée');
    } catch (err) {
      showAlert('Génération VLESS WS', err.message, true);
    }
  }

  document.querySelectorAll('[data-vws-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vwsActiveTab = btn.getAttribute('data-vws-tab') || 'client';
      renderVwsOutput();
    });
  });

  $('#vws-builder-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await runVwsGenerate(true);
  });

  $('#btn-vws-refresh')?.addEventListener('click', () => {
    void loadVlessWsPanel().catch((err) => showAlert('VLESS WS', err.message, true));
  });

  $('#btn-vws-import-uri')?.addEventListener('click', async () => {
    const raw = String($('#vws-import-uri')?.value || '').trim();
    if (!raw || !raw.toLowerCase().startsWith('vless://')) {
      showAlert('Import vless://', 'Collez un lien commençant par vless://', true);
      return;
    }
    try {
      const normalized = raw.replace(/^vless:\/\//i, 'http://');
      const parsed = new URL(normalized);
      const uuid = decodeURIComponent(parsed.username || '').trim();
      const address = (parsed.hostname || '').trim();
      const port = Number(parsed.port || 443);
      const params = parsed.searchParams;
      const wsHost = (params.get('host') || params.get('wsHost') || address).trim();
      const wsPath = decodeURIComponent(params.get('path') || '/ybws').trim() || '/ybws';
      const sni = (params.get('sni') || wsHost || address).trim();
      const allowInsecure = params.get('allowInsecure') === '0' || params.get('insecure') === '0' ? false : true;
      const remarks = parsed.hash ? decodeURIComponent(parsed.hash.slice(1)).trim() : 'YoungBoy_VLESS';
      if (!uuid || !address) {
        throw new Error('UUID ou adresse manquant dans le lien vless://');
      }
      fillVwsFormValues({
        remarks: remarks || 'YoungBoy_VLESS',
        address,
        port: Number.isFinite(port) && port > 0 ? port : 443,
        sni,
        wsHost,
        wsPath: wsPath.startsWith('/') ? wsPath : `/${wsPath}`,
        uuid,
        allowInsecure,
      });
      await runVwsGenerate(true);
      showToast('Lien vless:// importé et appliqué avec DNS DoH + blocage QUIC');
    } catch (err) {
      showAlert('Import vless://', err?.message || 'Lien vless:// invalide', true);
    }
  });

  $('#btn-vws-gen-uuid')?.addEventListener('click', async () => {
    const newUuid =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          });
    if ($('#vws-uuid')) $('#vws-uuid').value = newUuid;
    await runVwsGenerate(false);
  });

  $('#btn-vws-copy-client')?.addEventListener('click', async () => {
    if (!vwsCache?.clientJson) return;
    await navigator.clipboard.writeText(JSON.stringify(vwsCache.clientJson, null, 2)).catch(() => {});
    showToast('JSON Client Xray copié');
  });

  $('#btn-vws-copy-uri')?.addEventListener('click', async () => {
    if (!vwsCache?.uri) return;
    await navigator.clipboard.writeText(vwsCache.uri).catch(() => {});
    showToast('URI vless:// copiée');
  });

  $('#btn-vws-copy-server')?.addEventListener('click', async () => {
    if (!vwsCache?.serverJson) return;
    await navigator.clipboard.writeText(JSON.stringify(vwsCache.serverJson, null, 2)).catch(() => {});
    showToast('JSON Serveur Xray copié');
  });

  $('#btn-vws-dl-json')?.addEventListener('click', () => {
    if (!vwsCache?.clientJson) return;
    const rawName = String($('#vws-remarks')?.value || 'YoungBoy_VLESS').replace(/[^\w.-]/g, '_');
    const blob = new Blob([JSON.stringify(vwsCache.clientJson, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rawName}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('#btn-vws-use-current-host')?.addEventListener('click', () => {
    const curHost = window.location.hostname || '';
    if (curHost && $('#vws-host')) {
      $('#vws-host').value = curHost;
      showToast(`Host WebSocket mis à jour : ${curHost}`);
    }
  });

  $('#btn-vws-probe')?.addEventListener('click', async () => {
    const banner = $('#vws-probe-banner');
    const title = $('#vws-probe-title');
    const detail = $('#vws-probe-detail');
    if (banner) banner.hidden = false;
    if (title) title.textContent = 'Test handshake WebSocket en cours...';
    if (detail) detail.textContent = 'Connexion TCP/TLS et envoi HTTP Upgrade: websocket...';
    try {
      const vals = readVwsFormValues();
      const res = await api('/api/vless-ws/probe', {
        method: 'POST',
        body: JSON.stringify(vals),
      });
      if (title) title.textContent = res.ok ? `✅ WebSocket 101 OK (${res.latencyMs} ms)` : `⚠️ ${res.statusLine || 'Échec'} (${res.latencyMs} ms)`;
      const parts = [res.message || ''];
      if (typeof res.localOk === 'boolean') {
        parts.push(
          res.localOk
            ? `Serveur local (${vals.wsPath}) : ✅ 101 OK`
            : `Serveur local (${vals.wsPath}) : ⚠️ ${res.localStatusCode ?? 'échec'}`
        );
      }
      if (res.currentHost && !res.ok && res.currentHost !== res.testedHost) {
        parts.push(`Domaine actuel : ${res.currentHost}`);
      }
      if (detail) detail.textContent = parts.filter(Boolean).join(' · ');
    } catch (err) {
      if (title) title.textContent = 'Erreur test WebSocket';
      if (detail) detail.textContent = err.message;
    }
  });

  $('#vws-add-account-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const res = await api('/api/vless-ws/accounts', {
        method: 'POST',
        body: JSON.stringify({
          label: $('#vws-acc-label')?.value || 'Client VLESS',
          wsPath: $('#vws-acc-path')?.value || '/ybws',
          expiresDays: Number($('#vws-acc-days')?.value || 0),
        }),
      });
      if ($('#vws-acc-label')) $('#vws-acc-label').value = '';
      showToast(`Accès WebSocket créé (${res.account?.wsPath || '/ybws'})`);
      await loadVlessWsPanel();
    } catch (err) {
      showAlert('Création compte VLESS WS', err.message, true);
    }
  });

  $('#btn-tun-refresh')?.addEventListener('click', () => {
    void loadVlessWsPanel().catch((err) => showAlert('NPV / DarkTunnel', err.message, true));
  });

  $('#tun-create-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const label = String($('#tun-label')?.value || '').trim();
    const appFormat = String($('#tun-format')?.value || 'both');
    const expiresDays = Number($('#tun-days')?.value || 0);
    const quotaGb = Number($('#tun-quota-gb')?.value || 0);
    const maxDevices = Number($('#tun-max-devices')?.value || 0);
    const wsPath = String($('#tun-path')?.value || '/ybws').trim();
    if (!label) {
      showAlert('Création config', 'Renseignez le nom du client.', true);
      return;
    }
    try {
      const res = await api('/api/vless-ws/accounts', {
        method: 'POST',
        body: JSON.stringify({
          label,
          appFormat,
          expiresDays,
          quotaGb,
          maxDevices,
          wsPath,
        }),
      });
      const acc = res.account;
      const box = $('#tun-created-box');
      const fname = safeFileBase(acc.label);
      const encId = encodeURIComponent(acc.id);
      if (box) box.hidden = false;
      if ($('#tun-created-title')) $('#tun-created-title').textContent = `Configuration créée : ${acc.label}`;
      if ($('#tun-created-meta')) {
        const exp = acc.expiresAt ? new Date(acc.expiresAt).toLocaleDateString('fr-FR') : 'Illimitée';
        const q = acc.quotaBytes ? formatVwsBytes(acc.quotaBytes) : 'Illimité';
        const d = acc.maxDevices ? `${acc.maxDevices} appareil(s)` : 'Illimité';
        $('#tun-created-meta').textContent = `Durée : ${exp} · Quota : ${q} · Appareils : ${d}`;
      }
      if ($('#btn-tun-dl-npvs')) {
        $('#btn-tun-dl-npvs').setAttribute('data-auth-dl', `/api/vless-ws/accounts/${encId}/export?format=npvs`);
        $('#btn-tun-dl-npvs').setAttribute('data-filename', `${fname}.npvs`);
      }
      if ($('#btn-tun-dl-dark')) {
        $('#btn-tun-dl-dark').setAttribute('data-auth-dl', `/api/vless-ws/accounts/${encId}/export?format=dark`);
        $('#btn-tun-dl-dark').setAttribute('data-filename', `${fname}.dark`);
      }
      if ($('#btn-tun-dl-json')) {
        $('#btn-tun-dl-json').setAttribute('data-auth-dl', `/api/vless-ws/accounts/${encId}/export?format=json`);
        $('#btn-tun-dl-json').setAttribute('data-filename', `${fname}.json`);
      }
      if ($('#btn-tun-copy-json')) {
        $('#btn-tun-copy-json').onclick = () =>
          copyText(res.clientJson ? JSON.stringify(res.clientJson, null, 2) : '', 'JSON NPV / V2Box copié');
      }
      if ($('#btn-tun-copy-uri')) {
        $('#btn-tun-copy-uri').onclick = () => copyText(res.uri || '', 'Lien vless:// copié');
      }
      if ($('#tun-label')) $('#tun-label').value = '';
      showToast(`Config NPV / DarkTunnel créée pour ${acc.label}`);
      await loadVlessWsPanel();
    } catch (err) {
      showAlert('Création NPV / DarkTunnel', err.message, true);
    }
  });

  refreshYoungBoy().catch(() => {});
  setInterval(() => {
    if (document.hidden) return;
    if ((currentUser || ybToken) && (stateCache.runner?.running || stateCache.proxy_discovery?.discovering)) {
      refreshState().catch(() => {});
    }
  }, 2500);
  setInterval(() => {
    if (document.hidden) return;
    if ((currentUser || ybToken) && activeView === 'usage') {
      loadUsageView().catch(() => {});
    }
    if ((currentUser || ybToken) && activeView === 'tunnels' && currentUser?.role === 'admin') {
      loadVlessWsPanel().catch(() => {});
    }
  }, 15000);
})();
