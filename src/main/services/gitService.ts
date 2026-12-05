import fs from 'fs'
import { promises as fsp } from 'fs'
import path from 'path'
import * as git from 'isomorphic-git'
import type {
  BatchDeleteResultDto,
  CommitMeta,
  CommitResultDto,
  DiagnosticResult,
  DownloadResultDto,
  FileContentDto,
  GitCredential,
  GitRefsResult,
  GitRepo,
  HydrateRefsRequest,
  HydrateRefsResult,
  MergeBranchResult,
  RefItem,
  RepositoryTreeItem,
  RepositoryTreeResult,
  ServerConfig
} from '../../shared/types'
import { createGitHttpClient, diagnoseConnection as diagnoseHttp, GitHttpError } from './gitHttpAdapter'
import { getCachedCommits, putCommits } from './commitCacheService'
import {
  ensureEditorDir,
  getEditorDir,
  removeEditorDir,
  withTempWorkdir
} from './workdirManager'
import { emitProgress, translatePhase } from './progressService'

const MAX_FILE_SIZE = 1024 * 1024
const MAX_UPLOAD_SIZE = 5 * 1024 * 1024
const MAX_TREE_ITEMS = 5000
const HYDRATE_CONCURRENCY = 2
// 删除远程 ref 时本地仓库为空，isomorphic-git 仍要求 ref 可解析，用全零 OID 占位
const DELETE_REF_PLACEHOLDER = '0000000000000000000000000000000000000000'

const controllers = new Map<string, AbortController>()

export function cancelTask(taskId: string): void {
  controllers.get(taskId)?.abort()
}

interface TaskContext {
  taskId: string
  signal: AbortSignal
  progress: (phase: string, loaded: number, total?: number) => void
}

async function withTask<T>(
  taskId: string | undefined,
  run: (ctx: TaskContext) => Promise<T>
): Promise<T> {
  const id = taskId?.trim() || `internal-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const controller = new AbortController()
  controllers.set(id, controller)
  const ctx: TaskContext = {
    taskId: id,
    signal: controller.signal,
    progress: (phase, loaded, total) => emitProgress({ taskId: id, phase, loaded, total })
  }
  try {
    return await run(ctx)
  } finally {
    controllers.delete(id)
  }
}

function validateRepository(repo: GitRepo): void {
  if (!/^https?:\/\/[^\s]+$/i.test(repo.repoUrl)) {
    throw new Error('仓库地址必须以 http:// 或 https:// 开头')
  }
}

function assertWritable(credential: GitCredential): void {
  if (credential.role === 'readonly') {
    throw new Error('当前为只读凭据，请切换有写权限的凭据')
  }
}

function toUserError(error: unknown, action: string): Error {
  if (error instanceof GitHttpError) return error
  if (error instanceof Error) {
    const text = error.message || error.name
    if (error.name === 'AbortError' || /aborted|abort/i.test(text) || text.includes('操作已取消')) {
      return new Error('操作已取消')
    }
    if (/conflict/i.test(text) || error.name.includes('MergeConflict')) {
      return new Error(`${action}失败：存在合并冲突，请先在本地或服务端解决冲突`)
    }
    if (/protected|not allowed|pre-receive|hook declined|permission denied/i.test(text)) {
      return new Error(`${action}失败：服务端拒绝，可能是受保护分支或权限不足。${text}`)
    }
    if (/not-fast-forward|rejected/i.test(text)) {
      return new Error(`${action}失败：远程已更新，请刷新后重试。${text}`)
    }
    return new Error(`${action}失败：${text}`)
  }
  return new Error(`${action}失败：${String(error)}`)
}

function authorOf(credential: GitCredential): { name: string; email: string } {
  const name = credential.authorName.trim()
  const email = credential.authorEmail.trim()
  if (!name || !email) {
    throw new Error('凭据中必须填写 Commit Author 名称与邮箱')
  }
  return { name, email }
}

function safePath(dir: string, filePath: string): { fullPath: string; relativePath: string } {
  const relativePath = filePath.replace(/\\/g, '/').replace(/^\/+/, '').trim()
  const segments = relativePath.split('/')
  if (!relativePath || segments.includes('..')) {
    throw new Error('文件路径不合法')
  }
  const fullPath = path.resolve(dir, relativePath)
  if (fullPath !== dir && !fullPath.startsWith(dir + path.sep)) {
    throw new Error('文件路径超出仓库目录范围')
  }
  return { fullPath, relativePath }
}

export function matchesBranchPattern(name: string, patterns: string[]): boolean {
  return patterns.some((raw) => {
    const pattern = raw.trim()
    if (!pattern) return false
    const escaped = pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')
    return new RegExp(`^${escaped}$`).test(name)
  })
}

function sortRefs(items: RefItem[]): void {
  items.sort((left, right) => {
    const leftTime = left.commit?.timestamp
    const rightTime = right.commit?.timestamp
    if (leftTime !== undefined && rightTime !== undefined) return rightTime - leftTime
    if (leftTime !== undefined) return -1
    if (rightTime !== undefined) return 1
    return left.name.localeCompare(right.name, undefined, { numeric: true })
  })
}

function progressHandler(ctx: TaskContext): (event: { phase: string; loaded: number; total?: number }) => void {
  let lastLoaded = -1
  return (event) => {
    if (event.loaded === lastLoaded && !event.total) return
    lastLoaded = event.loaded
    ctx.progress(translatePhase(event.phase), event.loaded, event.total)
  }
}

async function shallowClone(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  dir: string,
  ref: string,
  ctx?: TaskContext,
  depth = 1
): Promise<void> {
  const http = createGitHttpClient(credential, server, ctx?.signal)
  await git.clone({
    fs,
    http,
    dir,
    url: repo.repoUrl,
    ref: ref.trim(),
    singleBranch: true,
    depth,
    noConfig: true,
    onProgress: ctx ? progressHandler(ctx) : undefined
  })
}

async function pushRef(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  dir: string,
  ref: string,
  remoteRef: string,
  ctx?: TaskContext
): Promise<void> {
  const http = createGitHttpClient(credential, server, ctx?.signal)
  await git.push({ fs, http, dir, url: repo.repoUrl, ref, remoteRef })
}

async function listServerRefItems(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig
): Promise<GitRefsResult> {
  validateRepository(repo)
  const http = createGitHttpClient(credential, server)
  const refs = await git.listServerRefs({ http, url: repo.repoUrl, symrefs: true })

  const head = refs.find((item) => item.ref === 'HEAD')
  const headTarget = head?.target?.replace(/^refs\/heads\//, '') ?? null

  const branchNames = refs
    .filter((item) => item.ref.startsWith('refs/heads/'))
    .map((item) => ({
      name: item.ref.replace(/^refs\/heads\//, ''),
      sha: item.oid
    }))
  const tagItems = refs
    .filter((item) => item.ref.startsWith('refs/tags/'))
    .map((item) => ({
      name: item.ref.replace(/^refs\/tags\//, ''),
      sha: item.oid
    }))

  const fallback =
    headTarget ??
    branchNames.find((item) => item.name === 'main')?.name ??
    branchNames.find((item) => item.name === 'master')?.name ??
    null

  const cached = getCachedCommits([...branchNames, ...tagItems].map((item) => item.sha))

  const branches: RefItem[] = branchNames.map((item) => ({
    name: item.name,
    sha: item.sha,
    isDefault: item.name === fallback,
    isProtectedLocal: matchesBranchPattern(item.name, server.protectedBranchPatterns),
    commit: cached[item.sha] ?? null
  }))
  const tags: RefItem[] = tagItems.map((item) => ({
    name: item.name,
    sha: item.sha,
    commit: cached[item.sha] ?? null
  }))

  sortRefs(branches)
  sortRefs(tags)

  return { defaultBranch: fallback, branches, tags }
}

export async function listRefs(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig
): Promise<GitRefsResult> {
  try {
    return await listServerRefItems(repo, credential, server)
  } catch (error) {
    throw toUserError(error, '读取远程分支与 Tag')
  }
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      await run(items[index])
    }
  })
  await Promise.all(workers)
}

async function readLatestCommit(
  dir: string,
  refSha: string,
  isTag: boolean
): Promise<CommitMeta> {
  if (isTag) {
    try {
      const result = await git.readTag({ fs, dir, oid: refSha })
      return {
        sha: refSha,
        timestamp: result.tag.tagger.timestamp * 1000,
        author: result.tag.tagger.name,
        email: result.tag.tagger.email,
        message: result.tag.message
      }
    } catch {
      /* 轻量 Tag 无 tag 对象，回退到提交信息 */
    }
  }
  const [entry] = await git.log({ fs, dir, depth: 1 })
  if (!entry) throw new Error('未找到提交记录')
  return {
    sha: refSha,
    timestamp: entry.commit.committer.timestamp * 1000,
    author: entry.commit.author.name,
    email: entry.commit.author.email,
    message: entry.commit.message
  }
}

export async function hydrateRefTimes(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  request: HydrateRefsRequest,
  taskId: string
): Promise<HydrateRefsResult> {
  validateRepository(repo)
  const targets: Array<{ type: 'branch' | 'tag'; name: string; sha: string }> = [
    ...request.branches.map((item) => ({ ...item, type: 'branch' as const })),
    ...request.tags.map((item) => ({ ...item, type: 'tag' as const }))
  ]
  if (targets.length === 0) return { items: [] }

  return withTask(taskId, async (ctx) => {
    const results: HydrateRefsResult['items'] = []
    let done = 0
    ctx.progress('补全引用信息', 0, targets.length)

    await runWithConcurrency(targets, HYDRATE_CONCURRENCY, async (target) => {
      if (ctx.signal.aborted) return
      try {
        const meta = await withTempWorkdir(async (dir) => {
          await shallowClone(repo, credential, server, dir, target.name, ctx)
          return readLatestCommit(dir, target.sha, target.type === 'tag')
        })
        putCommits([meta])
        results.push({ type: target.type, name: target.name, commit: meta })
      } catch (error) {
        if (ctx.signal.aborted) return
        // 单个 Ref 补全失败不阻断其余任务
      } finally {
        done += 1
        ctx.progress('补全引用信息', done, targets.length)
      }
    })

    return { items: results }
  })
}

export async function listBranchCommits(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  branch: string,
  depth: number,
  taskId: string
): Promise<CommitMeta[]> {
  validateRepository(repo)
  const target = branch.trim()
  if (!target) throw new Error('请选择分支')
  const limit = Math.min(Math.max(depth || 10, 1), 100)

  return withTask(taskId, async (ctx) => {
    try {
      return await withTempWorkdir(async (dir) => {
        await shallowClone(repo, credential, server, dir, target, ctx, limit)
        const entries = await git.log({ fs, dir, depth: limit })
        return entries.map((entry) => ({
          sha: entry.oid,
          timestamp: entry.commit.committer.timestamp * 1000,
          author: entry.commit.author.name,
          email: entry.commit.author.email,
          message: entry.commit.message
        }))
      })
    } catch (error) {
      throw toUserError(error, '读取提交记录')
    }
  })
}

export async function createBranch(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  branch: string,
  sourceRef: string
): Promise<RefItem> {
  validateRepository(repo)
  assertWritable(credential)
  const branchName = branch.trim()
  const source = sourceRef.trim()
  if (!branchName) throw new Error('请填写新分支名')
  if (!source) throw new Error('请选择基于的分支或 Tag')

  return withTempWorkdir(async (dir) => {
    try {
      await shallowClone(repo, credential, server, dir, source)
      await git.branch({ fs, dir, ref: branchName, checkout: false })
      const sha = await git.resolveRef({ fs, dir, ref: branchName })
      await pushRef(repo, credential, server, dir, branchName, `refs/heads/${branchName}`)
      return {
        name: branchName,
        sha,
        isDefault: false,
        isProtectedLocal: matchesBranchPattern(branchName, server.protectedBranchPatterns),
        commit: null
      }
    } catch (error) {
      throw toUserError(error, '创建分支')
    }
  })
}

async function deleteRemoteRef(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  remoteRef: string
): Promise<void> {
  await withTempWorkdir(async (dir) => {
    const http = createGitHttpClient(credential, server)
    await git.init({ fs, dir, defaultBranch: 'main' })
    await git.addRemote({ fs, dir, remote: 'origin', url: repo.repoUrl })
    await git.push({
      fs,
      http,
      dir,
      url: repo.repoUrl,
      ref: DELETE_REF_PLACEHOLDER,
      remoteRef,
      delete: true
    })
  })
}

export async function deleteBranch(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  branch: string
): Promise<void> {
  validateRepository(repo)
  assertWritable(credential)
  try {
    await deleteRemoteRef(repo, credential, server, `refs/heads/${branch}`)
    await removeEditorDir(repo.repoUrl, branch)
  } catch (error) {
    throw toUserError(error, '删除分支')
  }
}

export async function createTag(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  tagName: string,
  sourceRef: string
): Promise<RefItem> {
  validateRepository(repo)
  assertWritable(credential)
  const name = tagName.trim()
  const source = sourceRef.trim()
  if (!name) throw new Error('请填写 Tag 名')
  if (!source) throw new Error('请选择目标 Ref')

  return withTempWorkdir(async (dir) => {
    try {
      await shallowClone(repo, credential, server, dir, source)
      await git.tag({ fs, dir, ref: name })
      const sha = await git.resolveRef({ fs, dir, ref: name })
      await pushRef(repo, credential, server, dir, name, `refs/tags/${name}`)
      return { name, sha, commit: null }
    } catch (error) {
      throw toUserError(error, '创建 Tag')
    }
  })
}

export async function deleteTag(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  tagName: string
): Promise<void> {
  validateRepository(repo)
  assertWritable(credential)
  try {
    await deleteRemoteRef(repo, credential, server, `refs/tags/${tagName}`)
  } catch (error) {
    throw toUserError(error, '删除 Tag')
  }
}

export async function batchDeleteTags(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  names: string[]
): Promise<BatchDeleteResultDto> {
  validateRepository(repo)
  assertWritable(credential)
  const failures: Array<{ name: string; reason: string }> = []
  let successCount = 0

  for (const name of names) {
    try {
      await deleteRemoteRef(repo, credential, server, `refs/tags/${name}`)
      successCount += 1
    } catch (error) {
      failures.push({ name, reason: error instanceof Error ? error.message : String(error) })
    }
  }

  return { successCount, failures }
}

async function countFiles(dir: string): Promise<number> {
  let count = 0
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === '.git') continue
    if (entry.isDirectory()) count += await countFiles(path.join(dir, entry.name))
    else count += 1
  }
  return count
}

export async function downloadSnapshot(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  ref: string,
  targetDir: string,
  taskId: string
): Promise<DownloadResultDto> {
  validateRepository(repo)
  const target = path.resolve(targetDir.trim())
  if (!targetDir.trim()) throw new Error('请选择保存目录')
  if (!ref.trim()) throw new Error('请选择分支或 Tag')

  let existed = false
  try {
    const stat = await fsp.stat(target)
    if (!stat.isDirectory()) throw new Error('目标路径不是目录')
    existed = true
    const entries = await fsp.readdir(target)
    if (entries.length > 0) throw new Error('目标目录不为空，请选择空目录')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  return withTask(taskId, async (ctx) => {
    await fsp.mkdir(target, { recursive: true })
    try {
      await shallowClone(repo, credential, server, target, ref, ctx)
      if (ctx.signal.aborted) throw new Error('操作已取消')
      ctx.progress('清理 Git 元数据', 0)
      await fsp.rm(path.join(target, '.git'), { recursive: true, force: true })
      const fileCount = await countFiles(target)
      return { localPath: target, fileCount }
    } catch (error) {
      await fsp.rm(path.join(target, '.git'), { recursive: true, force: true }).catch(() => undefined)
      const entries = await fsp.readdir(target).catch(() => [] as string[])
      await Promise.all(
        entries.map((entry) => fsp.rm(path.join(target, entry), { recursive: true, force: true }))
      ).catch(() => undefined)
      if (!existed) await fsp.rm(target, { recursive: true, force: true }).catch(() => undefined)
      throw toUserError(error, '下载代码快照')
    }
  })
}

async function walkTree(dir: string, root: string, items: RepositoryTreeItem[]): Promise<void> {
  if (items.length >= MAX_TREE_ITEMS) return
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  entries.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
  for (const entry of entries) {
    if (items.length >= MAX_TREE_ITEMS) return
    if (entry.name === '.git') continue
    const fullPath = path.join(dir, entry.name)
    const relativePath = path.relative(root, fullPath).replace(/\\/g, '/')
    if (entry.isDirectory()) {
      items.push({
        id: relativePath,
        name: entry.name,
        type: 'tree',
        path: relativePath,
        mode: ''
      })
      await walkTree(fullPath, root, items)
    } else if (entry.isFile()) {
      items.push({
        id: relativePath,
        name: entry.name,
        type: 'blob',
        path: relativePath,
        mode: ''
      })
    }
  }
}

export async function prepareEditorWorkspace(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  ref: string,
  forceRefresh: boolean,
  taskId: string
): Promise<RepositoryTreeResult> {
  validateRepository(repo)
  const branch = ref.trim()
  if (!branch) throw new Error('请选择分支')

  return withTask(taskId, async (ctx) => {
    const dir = await ensureEditorDir(repo.repoUrl, branch, forceRefresh)
    const cloned = fs.existsSync(path.join(dir, '.git'))
    try {
      if (!cloned) {
        ctx.progress('准备工作区', 0)
        await shallowClone(repo, credential, server, dir, branch, ctx)
      }
      if (ctx.signal.aborted) throw new Error('操作已取消')
      ctx.progress('扫描文件列表', 0)
      const items: RepositoryTreeItem[] = []
      await walkTree(dir, dir, items)
      return { items, truncated: items.length >= MAX_TREE_ITEMS }
    } catch (error) {
      if (!cloned) await removeEditorDir(repo.repoUrl, branch)
      throw toUserError(error, '准备工作区')
    }
  })
}

function ensureEditorWorkspaceReady(repo: GitRepo, ref: string): string {
  const dir = getEditorDir(repo.repoUrl, ref.trim())
  if (!fs.existsSync(path.join(dir, '.git'))) {
    throw new Error('编辑工作区尚未准备或已过期，请点击刷新文件树后重试')
  }
  return dir
}

export async function readEditorFile(
  repo: GitRepo,
  ref: string,
  filePath: string
): Promise<FileContentDto> {
  const branch = ref.trim()
  if (!branch) throw new Error('请选择分支')
  try {
    const dir = ensureEditorWorkspaceReady(repo, branch)
    const { fullPath, relativePath } = safePath(dir, filePath)
    const stat = await fsp.stat(fullPath)
    if (!stat.isFile()) throw new Error('目标路径不是文件')
    if (stat.size > MAX_FILE_SIZE) {
      throw new Error(`文件大小 ${Math.round(stat.size / 1024)} KB，超过 1 MB 限制`)
    }
    const buffer = await fsp.readFile(fullPath)
    if (buffer.includes(0)) {
      throw new Error('该文件包含二进制内容，无法在编辑器中打开')
    }
    return { filePath: relativePath, branch, content: buffer.toString('utf8') }
  } catch (error) {
    throw toUserError(error, '读取文件')
  }
}

async function commitAndPush(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  dir: string,
  ref: string,
  filepath: string,
  message: string,
  mode: 'add' | 'remove',
  ctx?: TaskContext
): Promise<void> {
  const author = authorOf(credential)
  if (mode === 'remove') {
    await git.remove({ fs, dir, filepath })
  } else {
    await git.add({ fs, dir, filepath })
  }
  await git.commit({ fs, dir, message, author, committer: author })
  const http = createGitHttpClient(credential, server, ctx?.signal)
  await git.push({
    fs,
    http,
    dir,
    url: repo.repoUrl,
    ref,
    remoteRef: `refs/heads/${ref}`
  })
}

export async function updateEditorFile(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  ref: string,
  filePath: string,
  content: string,
  commitMessage: string,
  taskId: string
): Promise<CommitResultDto> {
  validateRepository(repo)
  assertWritable(credential)
  const branch = ref.trim()
  if (!branch) throw new Error('请选择分支')
  if (!commitMessage.trim()) throw new Error('请填写 Commit Message')

  return withTask(taskId, async (ctx) => {
    try {
      const dir = ensureEditorWorkspaceReady(repo, branch)
      const { fullPath, relativePath } = safePath(dir, filePath)
      await fsp.mkdir(path.dirname(fullPath), { recursive: true })
      await fsp.writeFile(fullPath, content, 'utf8')
      await commitAndPush(
        repo,
        credential,
        server,
        dir,
        branch,
        relativePath,
        commitMessage.trim(),
        'add',
        ctx
      )
      return { filePath: relativePath, branch }
    } catch (error) {
      throw toUserError(error, '提交文件')
    }
  })
}

export async function createEditorFile(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  ref: string,
  filePath: string,
  content: string,
  commitMessage: string,
  taskId: string
): Promise<CommitResultDto> {
  validateRepository(repo)
  assertWritable(credential)
  const branch = ref.trim()
  if (!branch) throw new Error('请选择分支')
  if (!commitMessage.trim()) throw new Error('请填写 Commit Message')

  return withTask(taskId, async (ctx) => {
    try {
      const dir = ensureEditorWorkspaceReady(repo, branch)
      const { fullPath, relativePath } = safePath(dir, filePath)
      if (fs.existsSync(fullPath)) throw new Error(`文件已存在：${relativePath}`)
      await fsp.mkdir(path.dirname(fullPath), { recursive: true })
      await fsp.writeFile(fullPath, content, 'utf8')
      await commitAndPush(
        repo,
        credential,
        server,
        dir,
        branch,
        relativePath,
        commitMessage.trim(),
        'add',
        ctx
      )
      return { filePath: relativePath, branch }
    } catch (error) {
      throw toUserError(error, '新建文件')
    }
  })
}

export async function deleteEditorFile(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  ref: string,
  filePath: string,
  commitMessage: string,
  taskId: string
): Promise<CommitResultDto> {
  validateRepository(repo)
  assertWritable(credential)
  const branch = ref.trim()
  if (!branch) throw new Error('请选择分支')
  if (!commitMessage.trim()) throw new Error('请填写 Commit Message')

  return withTask(taskId, async (ctx) => {
    try {
      const dir = ensureEditorWorkspaceReady(repo, branch)
      const { fullPath, relativePath } = safePath(dir, filePath)
      const stat = await fsp.stat(fullPath).catch(() => null)
      if (!stat || !stat.isFile()) throw new Error(`文件不存在：${relativePath}`)
      await fsp.rm(fullPath, { force: true })
      await commitAndPush(
        repo,
        credential,
        server,
        dir,
        branch,
        relativePath,
        commitMessage.trim(),
        'remove',
        ctx
      )
      return { filePath: relativePath, branch }
    } catch (error) {
      throw toUserError(error, '删除文件')
    }
  })
}

export async function uploadReplaceEditorFile(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  ref: string,
  targetFilePath: string,
  localFilePath: string,
  commitMessage: string,
  taskId: string
): Promise<CommitResultDto> {
  validateRepository(repo)
  assertWritable(credential)
  const branch = ref.trim()
  if (!branch) throw new Error('请选择分支')
  if (!commitMessage.trim()) throw new Error('请填写 Commit Message')

  return withTask(taskId, async (ctx) => {
    try {
      const dir = ensureEditorWorkspaceReady(repo, branch)
      const { fullPath, relativePath } = safePath(dir, targetFilePath)
      const localStat = await fsp.stat(localFilePath).catch(() => null)
      if (!localStat || !localStat.isFile()) throw new Error('本地文件不存在')
      if (localStat.size > MAX_UPLOAD_SIZE) {
        throw new Error(`本地文件大小 ${Math.round(localStat.size / 1024)} KB，超过 5 MB 限制`)
      }
      await fsp.mkdir(path.dirname(fullPath), { recursive: true })
      await fsp.copyFile(localFilePath, fullPath)
      await commitAndPush(
        repo,
        credential,
        server,
        dir,
        branch,
        relativePath,
        commitMessage.trim(),
        'add',
        ctx
      )
      return { filePath: relativePath, branch }
    } catch (error) {
      throw toUserError(error, '上传替换文件')
    }
  })
}

export async function mergeBranch(
  repo: GitRepo,
  credential: GitCredential,
  server: ServerConfig,
  sourceBranch: string,
  targetBranch: string,
  taskId: string
): Promise<MergeBranchResult> {
  validateRepository(repo)
  assertWritable(credential)
  const source = sourceBranch.trim()
  const target = targetBranch.trim()
  const author = authorOf(credential)
  if (!source || !target) throw new Error('请选择源分支和目标分支')
  if (source === target) throw new Error('源分支与目标分支不能相同')

  return withTask(taskId, async (ctx) => {
    try {
      return await withTempWorkdir(async (dir) => {
        ctx.progress('拉取仓库', 0)
        const http = createGitHttpClient(credential, server, ctx.signal)
        await git.clone({
          fs,
          http,
          dir,
          url: repo.repoUrl,
          noTags: true,
          noConfig: true,
          onProgress: progressHandler(ctx)
        })
        ctx.progress('拉取源分支', 0)
        await git.fetch({ fs, http, dir, url: repo.repoUrl, ref: source, singleBranch: true })
        await git.checkout({ fs, dir, ref: target })
        ctx.progress('执行合并', 0)
        const result = await git.merge({
          fs,
          dir,
          ours: target,
          theirs: `refs/remotes/origin/${source}`,
          author,
          committer: author,
          message: `Merge branch '${source}' into ${target}`
        })
        if (!result.alreadyMerged) {
          ctx.progress('推送目标分支', 0)
          await git.push({
            fs,
            http,
            dir,
            url: repo.repoUrl,
            ref: target,
            remoteRef: `refs/heads/${target}`
          })
        }
        // 合并后目标分支的复用工作区已过期，主动清理以便下次重新克隆
        await removeEditorDir(repo.repoUrl, target)
        return {
          merged: true,
          message: result.alreadyMerged
            ? '目标分支已包含源分支的提交，无需合并'
            : `已将 ${source} 合并到 ${target} 并推送到远程`,
          sourceBranch: source,
          targetBranch: target
        }
      })
    } catch (error) {
      throw toUserError(error, '合并分支')
    }
  })
}

export async function diagnoseConnection(
  repoUrl: string,
  credential: GitCredential,
  server: ServerConfig
): Promise<DiagnosticResult> {
  if (!/^https?:\/\/[^\s]+$/i.test(repoUrl)) {
    throw new Error('仓库地址必须以 http:// 或 https:// 开头')
  }
  return diagnoseHttp(repoUrl, credential, server)
}
