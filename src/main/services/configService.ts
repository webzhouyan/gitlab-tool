import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import type {
  AppConfig,
  CredentialRole,
  ExportedConfig,
  GitCredential,
  GitRepo,
  ServerConfig
} from '../../shared/types'

export const DEFAULT_PROTECTED_PATTERNS = ['master', 'main', 'release/*']

export function getConfigDir(): string {
  return path.join(app.getPath('appData'), 'GitLabTool')
}

export function getConfigPath(): string {
  return path.join(getConfigDir(), 'config.json')
}

function sanitizeServer(input: Partial<ServerConfig> | null | undefined): ServerConfig {
  const server = input ?? {}
  const patterns = Array.isArray(server.protectedBranchPatterns)
    ? server.protectedBranchPatterns
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
    : DEFAULT_PROTECTED_PATTERNS
  return {
    baseUrl: server.baseUrl ? String(server.baseUrl).trim().replace(/\/+$/, '') : undefined,
    ignoreSslErrors: Boolean(server.ignoreSslErrors),
    protectedBranchPatterns: patterns.length > 0 ? patterns : [...DEFAULT_PROTECTED_PATTERNS]
  }
}

function emptyConfig(): AppConfig {
  return {
    server: sanitizeServer(null),
    credentials: [],
    repos: [],
    currentCredentialId: null,
    currentRepoId: null
  }
}

function ensureDir(): void {
  fs.mkdirSync(getConfigDir(), { recursive: true })
}

function sanitizeCredential(input: Partial<GitCredential>): GitCredential {
  const role: CredentialRole =
    input.role === 'readonly' || input.role === 'release' || input.role === 'dev'
      ? input.role
      : 'dev'
  return {
    id: String(input.id ?? ''),
    name: String(input.name ?? ''),
    role,
    username: String(input.username ?? 'oauth2').trim() || 'oauth2',
    token: String(input.token ?? ''),
    authorName: String(input.authorName ?? ''),
    authorEmail: String(input.authorEmail ?? ''),
    remark: input.remark ? String(input.remark) : undefined
  }
}

function sanitizeRepo(input: Partial<GitRepo>): GitRepo {
  return {
    id: String(input.id ?? ''),
    name: String(input.name ?? ''),
    repoUrl: String(input.repoUrl ?? ''),
    defaultBranch: input.defaultBranch ?? null,
    isPinned: Boolean(input.isPinned),
    localPath: input.localPath ?? null,
    lastDownloadAt: input.lastDownloadAt ?? null
  }
}

export function sanitizeConfig(input: Partial<AppConfig> | null | undefined): AppConfig {
  const cfg = input ?? {}
  return {
    server: sanitizeServer(cfg.server),
    credentials: Array.isArray(cfg.credentials)
      ? cfg.credentials.map(sanitizeCredential).filter((item) => item.id)
      : [],
    repos: Array.isArray(cfg.repos) ? cfg.repos.map(sanitizeRepo).filter((item) => item.id) : [],
    currentCredentialId: cfg.currentCredentialId ?? null,
    currentRepoId: cfg.currentRepoId ?? null
  }
}

export function normalizeImport(input: unknown): ExportedConfig {
  const raw = (input ?? {}) as Partial<ExportedConfig>
  return {
    version: typeof raw.version === 'string' ? raw.version : '4.0',
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    server: sanitizeServer(raw.server),
    repos: Array.isArray(raw.repos)
      ? raw.repos.map((item) => ({
          ...sanitizeRepo(item),
          localPath: null,
          lastDownloadAt: null
        }))
      : []
  }
}

export function loadConfig(): AppConfig {
  try {
    ensureDir()
    const raw = fs.readFileSync(getConfigPath(), 'utf8')
    return sanitizeConfig(JSON.parse(raw))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return emptyConfig()
    }
    try {
      const backup = `${getConfigPath()}.${Date.now()}.bak`
      fs.renameSync(getConfigPath(), backup)
    } catch {
      /* ignore backup failure */
    }
    return emptyConfig()
  }
}

export function saveConfig(config: AppConfig): void {
  ensureDir()
  const target = getConfigPath()
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(sanitizeConfig(config), null, 2), 'utf8')
  fs.renameSync(tmp, target)
}
