import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectProjectFiles, readZipEntries } from './project_zip.js';

const GITHUB_API_BASE = 'https://api.github.com';
const WORKFLOW_FILE = 'build-mobile.yml';
const DEFAULT_REPO_NAME = 'youngboy-vpn';
const DEFAULT_BRANCH = 'main';
const SAFE_SEGMENT_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const NUMERIC_ID_RE = /^\d{1,20}$/;

export interface GitHubBuildStoredConfig {
  owner: string;
  repo: string;
  branch: string;
  apiUrl: string;
  tokenEnc: string;
  lastPushedAt: string | null;
  lastCommitSha: string | null;
  lastRunId: number | null;
}

export interface GitHubBuildServiceOptions {
  appRoot: string;
  dataDir: string;
  encryptSecret: (plain: string) => string;
  decryptSecret: (cipher: string) => string;
  defaultApiUrl?: string;
}

export interface GitHubRunArtifactSummary {
  id: number;
  name: string;
  sizeInBytes: number;
  expired: boolean;
  createdAt: string;
  files: Array<{ label: string; filename: string }>;
}

export interface GitHubJobStepSummary {
  name: string;
  status: string;
  conclusion: string | null;
  number: number;
}

export interface GitHubJobSummary {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
  currentStep: string | null;
  stepsCompleted: number;
  stepsTotal: number;
}

export interface GitHubRunSummary {
  id: number;
  runNumber: number;
  status: string;
  conclusion: string | null;
  event: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  jobs: GitHubJobSummary[];
  artifacts: GitHubRunArtifactSummary[];
}

function sanitizeSegment(value: unknown, fallback = ''): string {
  const clean = String(value ?? '').trim();
  if (!clean) return fallback;
  if (!SAFE_SEGMENT_RE.test(clean) || clean === '.' || clean === '..') {
    throw new Error(`Identifiant GitHub invalide : "${clean}".`);
  }
  return clean;
}

function sanitizeApiUrl(value: unknown, fallback = ''): string {
  const raw = String(value ?? '').trim().replace(/\/+$/, '');
  if (!raw) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('URL du serveur invalide (format https://... requis).');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error("L'URL du serveur doit commencer par https:// ou http://.");
  }
  if (/[\s"'`<>\\]/.test(raw)) {
    throw new Error("L'URL du serveur contient des caractères non autorisés.");
  }
  return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
}

function maskToken(token: string): string {
  if (!token) return '';
  if (token.length <= 10) return '••••';
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

function computeGitBlobSha1(content: Buffer): string {
  const header = Buffer.from(`blob ${content.length}\0`, 'utf8');
  return crypto.createHash('sha1').update(header).update(content).digest('hex');
}

function isAllowedArtifactDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host.endsWith('.githubusercontent.com') ||
      host.endsWith('.blob.core.windows.net')
    );
  } catch {
    return false;
  }
}

export class GitHubBuildService {
  private readonly appRoot: string;
  private readonly configFile: string;
  private readonly encryptSecret: (plain: string) => string;
  private readonly decryptSecret: (cipher: string) => string;
  private readonly defaultApiUrl: string;
  private config: GitHubBuildStoredConfig;

  constructor(opts: GitHubBuildServiceOptions) {
    this.appRoot = opts.appRoot;
    this.configFile = path.join(opts.dataDir, 'github_build_config.json');
    this.encryptSecret = opts.encryptSecret;
    this.decryptSecret = opts.decryptSecret;
    this.defaultApiUrl = (opts.defaultApiUrl || '').trim().replace(/\/+$/, '');
    this.config = this.loadConfig();
  }

  private loadConfig(): GitHubBuildStoredConfig {
    const defaults: GitHubBuildStoredConfig = {
      owner: '',
      repo: DEFAULT_REPO_NAME,
      branch: DEFAULT_BRANCH,
      apiUrl: this.defaultApiUrl,
      tokenEnc: '',
      lastPushedAt: null,
      lastCommitSha: null,
      lastRunId: null,
    };
    try {
      if (fs.existsSync(this.configFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.configFile, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          return {
            owner: typeof parsed.owner === 'string' ? parsed.owner : '',
            repo: typeof parsed.repo === 'string' && parsed.repo ? parsed.repo : DEFAULT_REPO_NAME,
            branch: typeof parsed.branch === 'string' && parsed.branch ? parsed.branch : DEFAULT_BRANCH,
            apiUrl: typeof parsed.apiUrl === 'string' && parsed.apiUrl ? parsed.apiUrl : this.defaultApiUrl,
            tokenEnc: typeof parsed.tokenEnc === 'string' ? parsed.tokenEnc : '',
            lastPushedAt: typeof parsed.lastPushedAt === 'string' ? parsed.lastPushedAt : null,
            lastCommitSha: typeof parsed.lastCommitSha === 'string' ? parsed.lastCommitSha : null,
            lastRunId: typeof parsed.lastRunId === 'number' ? parsed.lastRunId : null,
          };
        }
      }
    } catch {
      // ignore corrupted file, return defaults
    }
    return defaults;
  }

  private saveConfig(): void {
    fs.mkdirSync(path.dirname(this.configFile), { recursive: true });
    fs.writeFileSync(this.configFile, JSON.stringify(this.config, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  private getTokenAndSource(): { token: string; source: 'saved' | 'env' | 'none' } {
    if (this.config.tokenEnc) {
      try {
        const dec = this.decryptSecret(this.config.tokenEnc).trim();
        if (dec) return { token: dec, source: 'saved' };
      } catch {
        // key mismatch or corrupt payload; fall back to env
      }
    }
    const envTok = (process.env.GITHUB_TOKEN || '').trim();
    if (envTok) return { token: envTok, source: 'env' };
    return { token: '', source: 'none' };
  }

  private async ghRequest<T = any>(
    token: string,
    apiPath: string,
    init: { method?: string; body?: unknown } = {}
  ): Promise<{ status: number; ok: boolean; data: T; headers: Headers }> {
    const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'YoungBoy-VPN-Builder',
    };
    let bodyStr: string | undefined;
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyStr = JSON.stringify(init.body);
    }

    const resp = await fetch(`${GITHUB_API_BASE}${cleanPath}`, {
      method: init.method || 'GET',
      headers,
      body: bodyStr,
    });

    const text = await resp.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
    return { status: resp.status, ok: resp.ok, data, headers: resp.headers };
  }

  async configure(input: {
    token?: string;
    clearToken?: boolean;
    owner?: string;
    repo?: string;
    branch?: string;
    apiUrl?: string;
    fallbackOrigin?: string;
  }): Promise<{
    owner: string;
    repo: string;
    branch: string;
    apiUrl: string;
    hasToken: boolean;
    tokenPreview: string;
    tokenSource: string;
    githubUser: string | null;
    scopeWarning: string | null;
  }> {
    if (input.clearToken) {
      this.config.tokenEnc = '';
    }

    const incomingToken = typeof input.token === 'string' ? input.token.trim() : '';
    if (incomingToken) {
      this.config.tokenEnc = this.encryptSecret(incomingToken);
    }

    if (input.owner !== undefined) {
      this.config.owner = sanitizeSegment(input.owner, '');
    }
    if (input.repo !== undefined) {
      this.config.repo = sanitizeSegment(input.repo, DEFAULT_REPO_NAME);
    }
    if (input.branch !== undefined) {
      this.config.branch = sanitizeSegment(input.branch, DEFAULT_BRANCH);
    }
    if (input.apiUrl !== undefined) {
      this.config.apiUrl = sanitizeApiUrl(input.apiUrl, this.defaultApiUrl || input.fallbackOrigin || '');
    } else if (!this.config.apiUrl && input.fallbackOrigin) {
      this.config.apiUrl = sanitizeApiUrl(input.fallbackOrigin, '');
    }

    const { token, source } = this.getTokenAndSource();
    let githubUser: string | null = null;
    let scopeWarning: string | null = null;

    if (token) {
      const me = await this.ghRequest<{ login?: string; message?: string }>(token, '/user');
      if (!me.ok || !me.data?.login) {
        if (incomingToken) {
          this.config.tokenEnc = '';
        }
        throw new Error(me.data?.message || 'Token GitHub refusé ou expiré.');
      }
      githubUser = me.data.login;
      if (!this.config.owner) {
        this.config.owner = githubUser;
      }
      const rawScopes = me.headers.get('x-oauth-scopes');
      if (rawScopes !== null) {
        const scopes = rawScopes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const missing: string[] = [];
        if (!scopes.includes('repo')) missing.push('repo');
        if (!scopes.includes('workflow')) missing.push('workflow');
        if (missing.length > 0) {
          scopeWarning = `Permissions manquantes sur ce token classique : ${missing.join(', ')}.`;
        }
      }
    }

    this.saveConfig();

    return {
      owner: this.config.owner,
      repo: this.config.repo,
      branch: this.config.branch,
      apiUrl: this.config.apiUrl,
      hasToken: Boolean(token),
      tokenPreview: maskToken(token),
      tokenSource: source,
      githubUser,
      scopeWarning,
    };
  }

  private async ensureRepositoryAndBranch(token: string, owner: string, repo: string, branch: string): Promise<{
    createdRepo: boolean;
    baseCommitSha: string;
    baseTreeSha: string;
  }> {
    let createdRepo = false;
    let defaultBranch = branch;
    const repoCheck = await this.ghRequest<any>(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);

    if (repoCheck.status === 404) {
      const me = await this.ghRequest<{ login?: string }>(token, '/user');
      if (!me.ok || !me.data?.login) {
        throw new Error("Impossible de vérifier l'utilisateur GitHub.");
      }
      if (me.data.login.toLowerCase() !== owner.toLowerCase()) {
        throw new Error(`Le dépôt ${owner}/${repo} est introuvable. Créez-le ou utilisez votre compte ${me.data.login}.`);
      }
      const createResp = await this.ghRequest<any>(token, '/user/repos', {
        method: 'POST',
        body: {
          name: repo,
          private: true,
          auto_init: true,
          description: 'YoungBoy VPN - Application Android & iOS + Serveur',
        },
      });
      if (!createResp.ok) {
        throw new Error(createResp.data?.message || `Impossible de créer le dépôt GitHub "${repo}".`);
      }
      createdRepo = true;
      defaultBranch = String(createResp.data?.default_branch || branch);
      await new Promise((r) => setTimeout(r, 1300));
    } else if (!repoCheck.ok) {
      throw new Error(repoCheck.data?.message || `Erreur accès dépôt GitHub (${repoCheck.status}).`);
    } else if (repoCheck.data?.default_branch) {
      defaultBranch = String(repoCheck.data.default_branch);
    }

    let refResp = await this.ghRequest<any>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
    );

    if ((refResp.status === 404 || refResp.status === 409) && defaultBranch && defaultBranch !== branch) {
      const defRefResp = await this.ghRequest<any>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(defaultBranch)}`
      );
      if (defRefResp.ok && defRefResp.data?.object?.sha) {
        await this.ghRequest<any>(
          token,
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
          {
            method: 'POST',
            body: { ref: `refs/heads/${branch}`, sha: defRefResp.data.object.sha },
          }
        );
        refResp = await this.ghRequest<any>(
          token,
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
        );
      }
    }

    if (refResp.status === 404 || refResp.status === 409) {
      // Empty repo or branch missing: initialize via Contents API
      const initResp = await this.ghRequest<any>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/README.md`,
        {
          method: 'PUT',
          body: {
            message: 'Initialisation du dépôt YoungBoy VPN',
            content: Buffer.from('# YoungBoy VPN\n', 'utf8').toString('base64'),
            branch,
          },
        }
      );
      if (!initResp.ok && initResp.status !== 422) {
        throw new Error(initResp.data?.message || `Impossible d'initialiser la branche "${branch}".`);
      }
      await new Promise((r) => setTimeout(r, 800));
      refResp = await this.ghRequest<any>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
      );
    }

    if (!refResp.ok || !refResp.data?.object?.sha) {
      throw new Error(refResp.data?.message || `Branche "${branch}" introuvable sur ${owner}/${repo}.`);
    }

    const baseCommitSha = String(refResp.data.object.sha);
    const commitResp = await this.ghRequest<any>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits/${baseCommitSha}`
    );
    if (!commitResp.ok || !commitResp.data?.tree?.sha) {
      throw new Error(commitResp.data?.message || 'Impossible de lire le commit de base.');
    }

    return {
      createdRepo,
      baseCommitSha,
      baseTreeSha: String(commitResp.data.tree.sha),
    };
  }

  private async syncActionsVariable(
    token: string,
    owner: string,
    repo: string,
    name: string,
    value: string
  ): Promise<boolean> {
    if (!value) return false;
    const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/variables`;
    const patchResp = await this.ghRequest(token, `${base}/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: { name, value },
    });
    if (patchResp.ok || patchResp.status === 204) return true;
    if (patchResp.status === 404) {
      const createResp = await this.ghRequest(token, base, {
        method: 'POST',
        body: { name, value },
      });
      return createResp.ok || createResp.status === 201;
    }
    return false;
  }

  async pushAndTriggerBuild(opts: { apiUrl?: string; fallbackOrigin?: string } = {}): Promise<{
    ok: true;
    owner: string;
    repo: string;
    branch: string;
    apiUrl: string;
    createdRepo: boolean;
    pushedFiles: number;
    uploadedBlobs: number;
    commitSha: string;
    runId: number | null;
    runUrl: string;
    repoUrl: string;
  }> {
    const { token } = this.getTokenAndSource();
    if (!token) {
      throw new Error('Aucun token GitHub configuré. Collez votre token GitHub et enregistrez d’abord.');
    }

    if (opts.apiUrl !== undefined) {
      this.config.apiUrl = sanitizeApiUrl(opts.apiUrl, this.config.apiUrl || opts.fallbackOrigin || '');
    } else if (!this.config.apiUrl && opts.fallbackOrigin) {
      this.config.apiUrl = sanitizeApiUrl(opts.fallbackOrigin, '');
    }

    let owner = this.config.owner;
    if (!owner) {
      const me = await this.ghRequest<{ login?: string; message?: string }>(token, '/user');
      if (!me.ok || !me.data?.login) {
        throw new Error(me.data?.message || 'Token GitHub invalide.');
      }
      owner = me.data.login;
      this.config.owner = owner;
    }

    const repo = sanitizeSegment(this.config.repo, DEFAULT_REPO_NAME);
    const branch = sanitizeSegment(this.config.branch, DEFAULT_BRANCH);
    const apiUrl = this.config.apiUrl || this.defaultApiUrl || '';

    const { createdRepo, baseCommitSha, baseTreeSha } = await this.ensureRepositoryAndBranch(
      token,
      owner,
      repo,
      branch
    );

    const varSynced = await this.syncActionsVariable(token, owner, repo, 'YBVPN_API_URL', apiUrl);

    // Fetch existing tree SHAs to avoid re-uploading unchanged blobs
    const existingTreeMap = new Map<string, string>();
    const existingTreeResp = await this.ghRequest<any>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${baseTreeSha}?recursive=1`
    );
    if (existingTreeResp.ok && Array.isArray(existingTreeResp.data?.tree)) {
      for (const item of existingTreeResp.data.tree) {
        if (item?.type === 'blob' && item.path && item.sha) {
          existingTreeMap.set(String(item.path), String(item.sha));
        }
      }
    }

    const projectFiles = collectProjectFiles(this.appRoot);
    const treeEntries: Array<{ path: string; mode: string; type: 'blob'; sha: string }> = [];
    const toUpload: Array<{ name: string; content: Buffer; mode: string }> = [];

    for (const file of projectFiles) {
      const cleanName = file.name.replace(/^\/+/, '').replace(/\\/g, '/');
      if (!cleanName || cleanName.startsWith('data/') || cleanName.startsWith('logs/')) continue;
      const isExec = cleanName.endsWith('.sh') || cleanName.endsWith('.py');
      const mode = isExec ? '100755' : '100644';
      const localSha = computeGitBlobSha1(file.content);
      const remoteSha = existingTreeMap.get(cleanName);
      if (remoteSha && remoteSha === localSha) {
        treeEntries.push({ path: cleanName, mode, type: 'blob', sha: remoteSha });
      } else {
        toUpload.push({ name: cleanName, content: file.content, mode });
      }
    }

    let uploadedBlobs = 0;
    const concurrency = 6;
    for (let i = 0; i < toUpload.length; i += concurrency) {
      const chunk = toUpload.slice(i, i + concurrency);
      const uploaded = await Promise.all(
        chunk.map(async (item) => {
          const resp = await this.ghRequest<{ sha?: string; message?: string }>(
            token,
            `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
            {
              method: 'POST',
              body: {
                content: item.content.toString('base64'),
                encoding: 'base64',
              },
            }
          );
          if (!resp.ok || !resp.data?.sha) {
            throw new Error(`Échec upload GitHub (${item.name}) : ${resp.data?.message || resp.status}`);
          }
          return { path: item.name, mode: item.mode, type: 'blob' as const, sha: resp.data.sha };
        })
      );
      treeEntries.push(...uploaded);
      uploadedBlobs += uploaded.length;
    }

    let commitSha = baseCommitSha;
    const changedTree =
      uploadedBlobs > 0 || treeEntries.length !== existingTreeMap.size;

    const triggerDispatchAt = Date.now() - 2000;
    if (changedTree) {
      const newTreeResp = await this.ghRequest<{ sha?: string; message?: string }>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
        {
          method: 'POST',
          body: { tree: treeEntries },
        }
      );
      if (!newTreeResp.ok || !newTreeResp.data?.sha) {
        throw new Error(`Échec création arbre GitHub : ${newTreeResp.data?.message || newTreeResp.status}`);
      }

      const newCommitResp = await this.ghRequest<{ sha?: string; message?: string }>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
        {
          method: 'POST',
          body: {
            message: `YoungBoy VPN sync & mobile build (${new Date().toISOString()})`,
            tree: newTreeResp.data.sha,
            parents: [baseCommitSha],
          },
        }
      );
      if (!newCommitResp.ok || !newCommitResp.data?.sha) {
        throw new Error(`Échec création commit GitHub : ${newCommitResp.data?.message || newCommitResp.status}`);
      }
      commitSha = newCommitResp.data.sha;

      const updateRefResp = await this.ghRequest<any>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/heads/${encodeURIComponent(branch)}`,
        {
          method: 'PATCH',
          body: { sha: commitSha, force: true },
        }
      );
      if (!updateRefResp.ok) {
        throw new Error(
          updateRefResp.data?.message ||
            "Impossible de mettre à jour la branche (vérifiez que votre token possède bien la permission 'workflow')."
        );
      }
    }

    // Wait briefly to see if push triggered workflow automatically; otherwise trigger workflow_dispatch
    let detectedRun: any = null;
    if (changedTree && varSynced) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 1400));
        const runsResp = await this.ghRequest<any>(
          token,
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=3`
        );
        const latest = runsResp.ok && Array.isArray(runsResp.data?.workflow_runs) ? runsResp.data.workflow_runs[0] : null;
        if (latest && (latest.head_sha === commitSha || Date.parse(latest.created_at) >= triggerDispatchAt)) {
          detectedRun = latest;
          break;
        }
      }
    }

    if (!detectedRun) {
      const dispatchResp = await this.ghRequest<any>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
        {
          method: 'POST',
          body: {
            ref: branch,
            inputs: apiUrl ? { api_url: apiUrl } : {},
          },
        }
      );
      if (!dispatchResp.ok && dispatchResp.status !== 204) {
        throw new Error(
          dispatchResp.data?.message ||
            `Impossible de lancer le workflow GitHub (${dispatchResp.status}). Vérifiez les droits 'repo' et 'workflow'.`
        );
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise((r) => setTimeout(r, 1300));
        const runsResp = await this.ghRequest<any>(
          token,
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=3`
        );
        const latest = runsResp.ok && Array.isArray(runsResp.data?.workflow_runs) ? runsResp.data.workflow_runs[0] : null;
        if (latest && Date.parse(latest.created_at) >= triggerDispatchAt - 5000) {
          detectedRun = latest;
          break;
        }
      }
    }

    this.config.lastPushedAt = new Date().toISOString();
    this.config.lastCommitSha = commitSha;
    if (detectedRun?.id) {
      this.config.lastRunId = Number(detectedRun.id);
    }
    this.saveConfig();

    return {
      ok: true,
      owner,
      repo,
      branch,
      apiUrl,
      createdRepo,
      pushedFiles: treeEntries.length,
      uploadedBlobs,
      commitSha,
      runId: detectedRun?.id ? Number(detectedRun.id) : null,
      runUrl:
        detectedRun?.html_url ||
        `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions`,
      repoUrl: `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    };
  }

  private mapArtifactFiles(artifactName: string): Array<{ label: string; filename: string }> {
    const lower = artifactName.toLowerCase();
    if (lower.includes('android')) {
      return [
        { label: 'Télécharger APK Release (installable)', filename: 'YoungBoyVPN-release.apk' },
        { label: 'Télécharger APK Debug', filename: 'YoungBoyVPN-debug.apk' },
      ];
    }
    if (lower.includes('ios')) {
      return [{ label: 'Télécharger IPA (iOS)', filename: 'YoungBoyVPN-unsigned.ipa' }];
    }
    return [];
  }

  async getStatus(fallbackOrigin = ''): Promise<{
    configured: boolean;
    hasToken: boolean;
    tokenPreview: string;
    tokenSource: string;
    owner: string;
    repo: string;
    branch: string;
    apiUrl: string;
    lastPushedAt: string | null;
    lastCommitSha: string | null;
    lastRunId: number | null;
    repoUrl: string | null;
    runs: GitHubRunSummary[];
    error: string | null;
  }> {
    const { token, source } = this.getTokenAndSource();
    const owner = this.config.owner;
    const repo = this.config.repo || DEFAULT_REPO_NAME;
    const branch = this.config.branch || DEFAULT_BRANCH;
    const apiUrl = this.config.apiUrl || this.defaultApiUrl || fallbackOrigin || '';

    const baseResult = {
      configured: Boolean(token && owner && repo),
      hasToken: Boolean(token),
      tokenPreview: maskToken(token),
      tokenSource: source,
      owner,
      repo,
      branch,
      apiUrl,
      lastPushedAt: this.config.lastPushedAt,
      lastCommitSha: this.config.lastCommitSha,
      lastRunId: this.config.lastRunId,
      repoUrl: owner && repo ? `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` : null,
      runs: [] as GitHubRunSummary[],
      error: null as string | null,
    };

    if (!token || !owner || !repo) {
      return baseResult;
    }

    try {
      const runsResp = await this.ghRequest<any>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=5`
      );
      if (runsResp.status === 404) {
        return baseResult;
      }
      if (!runsResp.ok) {
        baseResult.error = runsResp.data?.message || `Erreur lecture GitHub Actions (${runsResp.status})`;
        return baseResult;
      }

      const rawRuns: any[] = Array.isArray(runsResp.data?.workflow_runs) ? runsResp.data.workflow_runs : [];
      const summaries: GitHubRunSummary[] = [];

      for (let i = 0; i < rawRuns.length; i++) {
        const r = rawRuns[i];
        const runId = Number(r.id);
        let jobs: GitHubJobSummary[] = [];
        let artifacts: GitHubRunArtifactSummary[] = [];

        if (i === 0) {
          const [jobsResp, artsResp] = await Promise.all([
            this.ghRequest<any>(
              token,
              `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/jobs`
            ),
            r.status === 'completed'
              ? this.ghRequest<any>(
                  token,
                  `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/artifacts`
                )
              : Promise.resolve({ ok: false, status: 0, data: null, headers: new Headers() }),
          ]);

          if (jobsResp.ok && Array.isArray(jobsResp.data?.jobs)) {
            jobs = jobsResp.data.jobs.map((j: any) => {
              const steps: any[] = Array.isArray(j.steps) ? j.steps : [];
              const activeStep =
                steps.find((s) => s.status === 'in_progress') ||
                steps.filter((s) => s.status === 'completed').slice(-1)[0] ||
                null;
              return {
                id: Number(j.id),
                name: String(j.name || 'Job'),
                status: String(j.status || ''),
                conclusion: j.conclusion ? String(j.conclusion) : null,
                startedAt: j.started_at ? String(j.started_at) : null,
                completedAt: j.completed_at ? String(j.completed_at) : null,
                currentStep: activeStep ? String(activeStep.name || '') : null,
                stepsCompleted: steps.filter((s) => s.status === 'completed').length,
                stepsTotal: steps.length,
              };
            });
          }

          if (artsResp.ok && Array.isArray(artsResp.data?.artifacts)) {
            artifacts = artsResp.data.artifacts.map((a: any) => ({
              id: Number(a.id),
              name: String(a.name || 'artifact'),
              sizeInBytes: Number(a.size_in_bytes || 0),
              expired: Boolean(a.expired),
              createdAt: String(a.created_at || ''),
              files: this.mapArtifactFiles(String(a.name || '')),
            }));
          }
        }

        summaries.push({
          id: runId,
          runNumber: Number(r.run_number || 0),
          status: String(r.status || ''),
          conclusion: r.conclusion ? String(r.conclusion) : null,
          event: String(r.event || ''),
          htmlUrl: String(r.html_url || ''),
          createdAt: String(r.created_at || ''),
          updatedAt: String(r.updated_at || ''),
          jobs,
          artifacts,
        });
      }

      baseResult.runs = summaries;
      if (summaries[0]) {
        this.config.lastRunId = summaries[0].id;
      }
      return baseResult;
    } catch (err: any) {
      baseResult.error = err?.message || 'Erreur communication GitHub';
      return baseResult;
    }
  }

  async downloadArtifact(
    runIdRaw: string,
    artifactIdRaw: string,
    requestedFileRaw = ''
  ): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
    const { token } = this.getTokenAndSource();
    if (!token || !this.config.owner || !this.config.repo) {
      throw new Error('Configuration GitHub incomplète.');
    }
    if (!NUMERIC_ID_RE.test(runIdRaw) || !NUMERIC_ID_RE.test(artifactIdRaw)) {
      throw new Error('Identifiant de build ou d’artifact invalide.');
    }
    const owner = sanitizeSegment(this.config.owner);
    const repo = sanitizeSegment(this.config.repo);

    // Verify artifact belongs to the configured repo and run
    const metaResp = await this.ghRequest<any>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts/${artifactIdRaw}`
    );
    if (!metaResp.ok || !metaResp.data?.id) {
      throw new Error(metaResp.data?.message || 'Artifact introuvable.');
    }
    if (metaResp.data.expired) {
      throw new Error('Cet artifact a expiré sur GitHub. Relancez une compilation.');
    }
    const artifactRunId = metaResp.data?.workflow_run?.id;
    if (artifactRunId && String(artifactRunId) !== runIdRaw) {
      throw new Error("L'artifact ne correspond pas au run demandé.");
    }

    const zipApiUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/actions/artifacts/${artifactIdRaw}/zip`;

    const firstResp = await fetch(zipApiUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'YoungBoy-VPN-Builder',
      },
    });

    let zipResp: globalThis.Response;
    if (firstResp.status >= 300 && firstResp.status < 400) {
      const location = firstResp.headers.get('location') || '';
      if (!location || !isAllowedArtifactDownloadUrl(location)) {
        throw new Error('URL de redirection artifact non autorisée.');
      }
      // Do NOT forward the GitHub PAT to the signed Azure/GitHub blob URL
      zipResp = await fetch(location, { method: 'GET', redirect: 'error' });
    } else {
      zipResp = firstResp;
    }

    if (!zipResp.ok) {
      throw new Error(`Téléchargement artifact impossible (HTTP ${zipResp.status}).`);
    }

    const zipBuffer = Buffer.from(await zipResp.arrayBuffer());
    const requestedFile = path.posix.basename(String(requestedFileRaw || '').trim());

    if (requestedFile && requestedFile !== '.' && requestedFile !== '..') {
      const entries = readZipEntries(zipBuffer);
      const match =
        entries.find((e) => path.posix.basename(e.name) === requestedFile) ||
        (requestedFile.endsWith('.apk')
          ? entries.find((e) => e.name.toLowerCase().endsWith('.apk'))
          : requestedFile.endsWith('.ipa')
            ? entries.find((e) => e.name.toLowerCase().endsWith('.ipa'))
            : undefined);
      if (!match) {
        throw new Error(`Fichier "${requestedFile}" introuvable dans cet artifact.`);
      }
      const safeName = path.posix.basename(match.name).replace(/[^\w.-]/g, '_');
      const contentType = safeName.endsWith('.apk')
        ? 'application/vnd.android.package-archive'
        : safeName.endsWith('.ipa')
          ? 'application/octet-stream'
          : 'application/octet-stream';
      return { filename: safeName, contentType, buffer: match.content };
    }

    const safeZipName = `${String(metaResp.data.name || 'youngboy-vpn-artifact').replace(/[^\w.-]/g, '_')}.zip`;
    return {
      filename: safeZipName,
      contentType: 'application/zip',
      buffer: zipBuffer,
    };
  }

  private getArtifactCacheDir(): string {
    return path.resolve(os.tmpdir(), 'yb-gh-artifacts');
  }

  private pruneArtifactCache(cacheDir: string): void {
    try {
      if (!fs.existsSync(cacheDir)) return;
      const now = Date.now();
      const entries = fs
        .readdirSync(cacheDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
          const full = path.join(cacheDir, f);
          const st = fs.statSync(full);
          return { base: f.replace(/\.json$/, ''), mtimeMs: st.mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      entries.forEach((item, idx) => {
        if (idx >= 4 || now - item.mtimeMs > 30 * 60_000) {
          fs.rmSync(path.join(cacheDir, `${item.base}.json`), { force: true });
          fs.rmSync(path.join(cacheDir, `${item.base}.bin`), { force: true });
        }
      });
    } catch {
      // ignore cleanup failures
    }
  }

  async prepareArtifactDownload(
    runIdRaw: string,
    artifactIdRaw: string,
    requestedFileRaw = ''
  ): Promise<{
    fileId: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
    chunkSize: number;
  }> {
    if (!NUMERIC_ID_RE.test(runIdRaw) || !NUMERIC_ID_RE.test(artifactIdRaw)) {
      throw new Error('Identifiant de build ou d’artifact invalide.');
    }
    const cleanReqFile = path.posix.basename(String(requestedFileRaw || '').trim());
    const fileId = crypto
      .createHash('sha256')
      .update(`${this.config.owner}/${this.config.repo}:${runIdRaw}:${artifactIdRaw}:${cleanReqFile}`)
      .digest('hex')
      .slice(0, 32);

    const cacheDir = this.getArtifactCacheDir();
    fs.mkdirSync(cacheDir, { recursive: true });
    const metaPath = path.resolve(cacheDir, `${fileId}.json`);
    const binPath = path.resolve(cacheDir, `${fileId}.bin`);
    if (!metaPath.startsWith(cacheDir + path.sep) || !binPath.startsWith(cacheDir + path.sep)) {
      throw new Error('Chemin de cache invalide.');
    }

    const chunkSize = 6 * 1024 * 1024;
    try {
      if (fs.existsSync(metaPath) && fs.existsSync(binPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const st = fs.statSync(binPath);
        if (
          meta &&
          typeof meta.filename === 'string' &&
          st.size === Number(meta.sizeBytes) &&
          Date.now() - st.mtimeMs < 25 * 60_000
        ) {
          return {
            fileId,
            filename: meta.filename,
            contentType: String(meta.contentType || 'application/octet-stream'),
            sizeBytes: st.size,
            chunkSize,
          };
        }
      }
    } catch {
      // ignore stale cache and regenerate
    }

    const out = await this.downloadArtifact(runIdRaw, artifactIdRaw, requestedFileRaw);
    this.pruneArtifactCache(cacheDir);
    fs.writeFileSync(binPath, out.buffer);
    fs.writeFileSync(
      metaPath,
      JSON.stringify({
        filename: out.filename,
        contentType: out.contentType,
        sizeBytes: out.buffer.length,
        createdAt: Date.now(),
      }),
      'utf8'
    );

    return {
      fileId,
      filename: out.filename,
      contentType: out.contentType,
      sizeBytes: out.buffer.length,
      chunkSize,
    };
  }

  async readPreparedChunk(
    fileIdRaw: string,
    offsetRaw: number,
    lengthRaw: number
  ): Promise<{ chunk: Buffer; totalSize: number; filename: string; contentType: string }> {
    const fileId = String(fileIdRaw || '').trim();
    if (!/^[a-f0-9]{32}$/.test(fileId)) {
      throw new Error('Identifiant de fichier invalide.');
    }
    const cacheDir = this.getArtifactCacheDir();
    const metaPath = path.resolve(cacheDir, `${fileId}.json`);
    const binPath = path.resolve(cacheDir, `${fileId}.bin`);
    if (!metaPath.startsWith(cacheDir + path.sep) || !binPath.startsWith(cacheDir + path.sep)) {
      throw new Error('Chemin de cache invalide.');
    }
    if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
      throw new Error('Téléchargement expiré, veuillez relancer le téléchargement.');
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const st = fs.statSync(binPath);
    const totalSize = st.size;
    const offset = Math.max(0, Math.floor(Number(offsetRaw) || 0));
    if (offset >= totalSize) {
      return {
        chunk: Buffer.alloc(0),
        totalSize,
        filename: String(meta.filename || 'artifact.bin'),
        contentType: String(meta.contentType || 'application/octet-stream'),
      };
    }

    const maxLen = 10 * 1024 * 1024;
    const reqLen = Math.max(1, Math.min(maxLen, Math.floor(Number(lengthRaw) || 6 * 1024 * 1024)));
    const readLen = Math.min(reqLen, totalSize - offset);
    const buf = Buffer.allocUnsafe(readLen);
    const fh = await fs.promises.open(binPath, 'r');
    try {
      await fh.read(buf, 0, readLen, offset);
    } finally {
      await fh.close();
    }

    return {
      chunk: buf,
      totalSize,
      filename: String(meta.filename || 'artifact.bin'),
      contentType: String(meta.contentType || 'application/octet-stream'),
    };
  }
}
