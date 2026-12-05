import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import type { CommitMeta } from '../../shared/types'

type CommitCache = Record<string, CommitMeta>

let memoryCache: CommitCache | null = null

function getCachePath(): string {
  return path.join(app.getPath('appData'), 'GitLabTool', 'commit-cache.json')
}

function loadCache(): CommitCache {
  if (memoryCache) return memoryCache
  try {
    const raw = fs.readFileSync(getCachePath(), 'utf8')
    const parsed = JSON.parse(raw)
    const result: CommitCache = {}
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [sha, value] of Object.entries(parsed as Record<string, unknown>)) {
        const meta = value as Partial<CommitMeta>
        if (!meta || typeof meta !== 'object') continue
        if (!meta.sha || typeof meta.timestamp !== 'number') continue
        result[sha] = {
          sha: String(meta.sha),
          timestamp: Number(meta.timestamp),
          author: String(meta.author ?? ''),
          email: meta.email ? String(meta.email) : undefined,
          message: String(meta.message ?? '')
        }
      }
    }
    memoryCache = result
    return result
  } catch {
    memoryCache = {}
    return memoryCache
  }
}

function writeCache(cache: CommitCache): void {
  try {
    const target = getCachePath()
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const tmp = `${target}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8')
    fs.renameSync(tmp, target)
  } catch {
    /* 缓存写入失败不影响主流程 */
  }
}

export function getCachedCommit(sha: string): CommitMeta | null {
  return loadCache()[sha] ?? null
}

export function getCachedCommits(shas: string[]): Record<string, CommitMeta> {
  const cache = loadCache()
  const result: Record<string, CommitMeta> = {}
  for (const sha of shas) {
    if (cache[sha]) result[sha] = cache[sha]
  }
  return result
}

export function putCommits(metas: CommitMeta[]): void {
  if (metas.length === 0) return
  const cache = loadCache()
  let changed = false
  for (const meta of metas) {
    if (!meta.sha) continue
    cache[meta.sha] = meta
    changed = true
  }
  if (changed) writeCache(cache)
}

export function clearCommitCache(): void {
  memoryCache = {}
  writeCache({})
}
