import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import type { AppConfig, ExportedConfig } from '../../shared/types'

export function getConfigDir(): string {
  return path.join(app.getPath('appData'), 'GitLabTool')
}

export function getConfigPath(): string {
  return path.join(getConfigDir(), 'config.json')
}

function emptyConfig(): AppConfig {
  return {
    instances: [],
    tokens: [],
    projects: [],
    currentInstanceId: null,
    currentTokenId: null,
    currentProjectId: null
  }
}

function ensureDir(): void {
  fs.mkdirSync(getConfigDir(), { recursive: true })
}

export function sanitizeConfig(input: Partial<AppConfig> | null | undefined): AppConfig {
  const cfg = input ?? {}
  return {
    instances: Array.isArray(cfg.instances) ? cfg.instances : [],
    tokens: Array.isArray(cfg.tokens) ? cfg.tokens : [],
    projects: Array.isArray(cfg.projects) ? cfg.projects : [],
    currentInstanceId: cfg.currentInstanceId ?? null,
    currentTokenId: cfg.currentTokenId ?? null,
    currentProjectId: cfg.currentProjectId ?? null
  }
}

export function normalizeImport(input: unknown): ExportedConfig {
  const raw = (input ?? {}) as Partial<ExportedConfig>
  return {
    version: typeof raw.version === 'string' ? raw.version : '2.1',
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    instances: Array.isArray(raw.instances)
      ? raw.instances.map((item) => ({ ...item, ignoreSslErrors: Boolean(item.ignoreSslErrors) }))
      : [],
    projects: Array.isArray(raw.projects)
      ? raw.projects.map((item) => ({ ...item, isPinned: Boolean(item.isPinned) }))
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
