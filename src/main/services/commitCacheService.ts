import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import type { CommitMeta } from '../../shared/types'

interface CommitLogCacheEntry {
  sha: string
  depth: number
  commits: CommitMeta[]
}

type CommitCache = Record<string, CommitLogCacheEntry>

let memoryCache: CommitCache | null = null

function getCachePath(): string {
  return path.join(app.getPath('appData'), 'GitLabTool', 'commit-cache.json')
}

function cacheKey(repoUrl: string, sha: string): string {
  return `${repoUrl}::${sha}`
}

function sanitizeCommits(input: unknown): CommitMeta[] {
  if (!Array.isArray(input)) return []
  const result: CommitMeta[] = []
  for (const item of input) {
    const meta = item as Partial<CommitMeta>
    if (!meta || typeof meta !== 'object') continue
    if (!meta.sha || typeof meta.timestamp !== 'number') continue
    result.push({
      sha: String(meta.sha),
      timestamp: Number(meta.timestamp),
      author: String(meta.author ?? ''),
      email: meta.email ? String(meta.email) : undefined,
      message: String(meta.message ?? '')
    })
  }
  return result
}

function loadCache(): CommitCache {
  if (memoryCache) return memoryCache
  try {
    const raw = fs.readFileSync(getCachePath(), 'utf8')
    const parsed = JSON.parse(raw)
    const result: CommitCache = {}
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        const entry = value as Partial<CommitLogCacheEntry>
        if (!entry || typeof entry !== 'object') continue
        if (!entry.sha || !Array.isArray(entry.commits)) continue
        const commits = sanitizeCommits(entry.commits)
        if (commits.length === 0) continue
        result[key] = {
          sha: String(entry.sha),
          depth: Number(entry.depth ?? commits.length),
          commits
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

export function getCachedCommitLog(
  repoUrl: string,
  sha: string,
  depth: number
): CommitMeta[] | null {
  if (!sha) return null
  const entry = loadCache()[cacheKey(repoUrl, sha)]
  if (!entry) return null
  if (entry.sha !== sha) return null
  if (entry.depth < depth) return null
  return entry.commits.slice(0, depth)
}

export function putCommitLog(
  repoUrl: string,
  sha: string,
  commits: CommitMeta[],
  requestedDepth: number
): void {
  if (!sha || commits.length === 0) return
  const cache = loadCache()
  const key = cacheKey(repoUrl, sha)
  const depth = Math.max(requestedDepth, commits.length)
  const existing = cache[key]
  if (existing && existing.depth >= depth && existing.commits.length >= commits.length) {
    return
  }
  cache[key] = { sha, depth, commits }
  writeCache(cache)
}

export function clearCommitCache(): void {
  memoryCache = {}
  writeCache({})
}
