import { Agent, fetch as undiciFetch } from 'undici'
import type {
  BranchDto,
  GitLabInstance,
  MergeRequestDto,
  MergeRequestPayload,
  ProjectDto,
  ProjectEntry,
  RepositoryTreeItem,
  RepositoryTreeResult,
  TagDto,
  UserDto
} from '../../shared/types'

export class GitLabError extends Error {
  statusCode?: number

  constructor(message: string, statusCode?: number) {
    super(message)
    this.name = 'GitLabError'
    this.statusCode = statusCode
  }
}

const agentCache = new Map<string, Agent>()

export function agentFor(instance: GitLabInstance): Agent {
  const key = `${instance.id}|${instance.ignoreSslErrors}`
  const cached = agentCache.get(key)
  if (cached) return cached
  const agent = new Agent({
    connect: {
      rejectUnauthorized: !instance.ignoreSslErrors
    }
  })
  agentCache.set(key, agent)
  return agent
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function resolveProjectRef(project: Pick<ProjectEntry, 'gitlabProjectId' | 'projectPath'>): string {
  if (project.gitlabProjectId) return String(project.gitlabProjectId)
  return encodeURIComponent(project.projectPath)
}

interface SimpleHeaders {
  get(name: string): string | null
}

export interface RawResponse<T> {
  data: T
  status: number
  headers: SimpleHeaders
}

interface RequestOptions {
  method?: string
  token?: string
  body?: unknown
  query?: Record<string, string | number | boolean | undefined | null>
  allowStatus?: number[]
  timeoutMs?: number
}

export function buildApiUrl(
  instance: GitLabInstance,
  apiPath: string,
  query?: Record<string, string | number | boolean | undefined | null>
): URL {
  const url = new URL(`${normalizeBaseUrl(instance.baseUrl)}/api/v4${apiPath}`)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue
      url.searchParams.set(key, String(value))
    }
  }
  return url
}

export function buildHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (token) headers['PRIVATE-TOKEN'] = token
  return headers
}

export function describeNetworkError(error: unknown): string {
  const raw = error as { message?: string; cause?: { message?: string; code?: string } } | undefined
  const message = [raw?.message, raw?.cause?.message, raw?.cause?.code]
    .filter(Boolean)
    .join(' / ')
  if (/certificate|self.signed|SSL|TLS|CERT/i.test(message)) {
    return `无法连接 GitLab：SSL 证书校验失败，可在实例配置中开启「忽略 SSL 证书错误」（${message}）`
  }
  if (/timeout|timed out|aborted/i.test(message)) {
    return '请求超时，请检查网络后重试'
  }
  return `无法连接 GitLab，请检查地址、SSL 设置和网络（${message}）`
}

function extractServerMessage(body: unknown): string | undefined {
  if (!body) return undefined
  if (typeof body === 'string') return body.slice(0, 300)
  if (typeof body === 'object') {
    const obj = body as Record<string, unknown>
    const raw = obj.message ?? obj.error ?? obj.error_description
    if (typeof raw === 'string') return raw
    if (raw !== undefined) return JSON.stringify(raw)
  }
  return undefined
}

function statusText(status: number): string {
  if (status === 401) return 'Token 无效或已过期，请重新验证'
  if (status === 403) return '权限不足，或该资源受保护（分支 / Tag）'
  if (status === 404) return '项目 / 分支 / Tag / 文件不存在，请检查路径或刷新列表'
  if (status === 405) return '当前状态不可合并（可能存在冲突或未满足合并条件）'
  if (status === 406) return '分支受保护，无法合并'
  if (status === 409) return '冲突：已存在相同 Merge Request 或存在代码冲突'
  if (status === 422) return '无法处理：合并条件未满足、存在冲突或参数无效'
  if (status >= 500) return 'GitLab 服务端错误，请稍后重试'
  return `请求失败（HTTP ${status}）`
}

export async function request<T>(
  instance: GitLabInstance,
  apiPath: string,
  options: RequestOptions = {}
): Promise<RawResponse<T>> {
  const url = buildApiUrl(instance, apiPath, options.query)
  const headers = buildHeaders(options.token)
  let body: string | undefined
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }

  let response: Awaited<ReturnType<typeof undiciFetch>>
  try {
    response = await undiciFetch(url, {
      method: options.method ?? 'GET',
      headers,
      body,
      dispatcher: agentFor(instance),
      signal: AbortSignal.timeout(options.timeoutMs ?? 30_000)
    })
  } catch (error) {
    throw new GitLabError(describeNetworkError(error))
  }

  const text = await response.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
  }

  const allowStatus = options.allowStatus ?? []
  if (!response.ok && !allowStatus.includes(response.status)) {
    const serverMessage = extractServerMessage(parsed)
    throw new GitLabError(
      `${statusText(response.status)}${serverMessage ? `：${serverMessage}` : ''}`,
      response.status
    )
  }

  return {
    data: parsed as T,
    status: response.status,
    headers: response.headers
  }
}

export function extractServerMessageSafe(body: unknown): string | undefined {
  return extractServerMessage(body)
}

export function statusTextOf(status: number): string {
  return statusText(status)
}

export async function requestAll<T>(
  instance: GitLabInstance,
  apiPath: string,
  token: string,
  query: Record<string, string | number | boolean | undefined | null> = {}
): Promise<T[]> {
  const result: T[] = []
  let page = 1
  while (true) {
    const response = await request<T[]>(instance, apiPath, {
      token,
      query: { ...query, per_page: 100, page }
    })
    if (Array.isArray(response.data)) result.push(...response.data)
    const nextRaw = response.headers.get('x-next-page')
    const next = nextRaw ? Number(nextRaw) : 0
    if (!nextRaw || !Number.isFinite(next) || next <= 0) break
    page = next
  }
  return result
}

export async function testInstance(instance: GitLabInstance): Promise<{ status: number }> {
  const response = await request<unknown>(instance, '/version', {
    allowStatus: [200, 401]
  })
  return { status: response.status }
}

export async function verifyToken(instance: GitLabInstance, token: string): Promise<UserDto> {
  const response = await request<UserDto>(instance, '/user', { token })
  return response.data
}

export async function getProject(
  instance: GitLabInstance,
  token: string,
  projectRef: string
): Promise<ProjectDto> {
  const response = await request<ProjectDto>(
    instance,
    `/projects/${encodeURIComponent(projectRef)}`,
    { token }
  )
  return response.data
}

export async function syncProjects(
  instance: GitLabInstance,
  token: string,
  options: { minAccessLevel30: boolean; excludeArchived: boolean }
): Promise<ProjectDto[]> {
  const query: Record<string, string | number | boolean | undefined> = {
    membership: true,
    simple: true
  }
  if (options.minAccessLevel30) query.min_access_level = 30
  if (options.excludeArchived) query.archived = false
  return requestAll<ProjectDto>(instance, '/projects', token, query)
}

export async function searchProjects(
  instance: GitLabInstance,
  token: string,
  keyword: string
): Promise<ProjectDto[]> {
  const response = await request<ProjectDto[]>(instance, '/projects', {
    token,
    query: {
      membership: true,
      simple: true,
      search: keyword,
      per_page: 50
    }
  })
  return Array.isArray(response.data) ? response.data : []
}

export async function listBranches(
  instance: GitLabInstance,
  token: string,
  projectRef: string
): Promise<BranchDto[]> {
  const branches = await requestAll<BranchDto>(
    instance,
    `/projects/${projectRef}/repository/branches`,
    token
  )

  return branches.sort((left, right) => {
    const leftTime = branchCommitTime(left)
    const rightTime = branchCommitTime(right)
    if (leftTime === null && rightTime === null) return 0
    if (leftTime === null) return 1
    if (rightTime === null) return -1
    return rightTime - leftTime
  })
}

function branchCommitTime(branch: BranchDto): number | null {
  const commit = branch.commit
  if (!commit) return null
  const raw = commit.committed_date ?? commit.created_at ?? commit.authored_date
  if (!raw) return null
  const timestamp = Date.parse(raw)
  return Number.isNaN(timestamp) ? null : timestamp
}

const TREE_MAX_PAGES = 30
const TREE_MAX_ITEMS = 3000

export async function listRepositoryTree(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  ref: string
): Promise<RepositoryTreeResult> {
  const items: RepositoryTreeItem[] = []
  let page = 1
  let truncated = false

  while (true) {
    const response = await request<RepositoryTreeItem[]>(
      instance,
      `/projects/${projectRef}/repository/tree`,
      {
        token,
        query: { ref, recursive: true, per_page: 100, page }
      }
    )

    const batch = Array.isArray(response.data) ? response.data : []
    for (const item of batch) {
      if (item.type !== 'tree' && item.type !== 'blob') continue
      if (items.length >= TREE_MAX_ITEMS) {
        truncated = true
        break
      }
      items.push({
        id: String(item.id),
        name: item.name,
        type: item.type,
        path: item.path,
        mode: item.mode
      })
    }

    if (truncated) break

    const nextRaw = response.headers.get('x-next-page')
    const next = nextRaw ? Number(nextRaw) : 0
    if (!nextRaw || !Number.isFinite(next) || next <= 0) break

    if (page >= TREE_MAX_PAGES) {
      truncated = true
      break
    }
    page = next
  }

  return { items, truncated }
}

export async function createBranch(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  branch: string,
  ref: string
): Promise<BranchDto> {
  const response = await request<BranchDto>(instance, `/projects/${projectRef}/repository/branches`, {
    method: 'POST',
    token,
    body: { branch, ref }
  })
  return response.data
}

export async function deleteBranch(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  branch: string
): Promise<void> {
  await request<unknown>(
    instance,
    `/projects/${projectRef}/repository/branches/${encodeURIComponent(branch)}`,
    { method: 'DELETE', token }
  )
}

export async function listTags(
  instance: GitLabInstance,
  token: string,
  projectRef: string
): Promise<TagDto[]> {
  return requestAll<TagDto>(instance, `/projects/${projectRef}/repository/tags`, token)
}

export async function createTag(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  tagName: string,
  ref: string
): Promise<TagDto> {
  const response = await request<TagDto>(instance, `/projects/${projectRef}/repository/tags`, {
    method: 'POST',
    token,
    body: { tag_name: tagName, ref }
  })
  return response.data
}

export async function deleteTag(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  tagName: string
): Promise<void> {
  await request<unknown>(
    instance,
    `/projects/${projectRef}/repository/tags/${encodeURIComponent(tagName)}`,
    { method: 'DELETE', token }
  )
}

export async function createMergeRequest(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  payload: MergeRequestPayload
): Promise<MergeRequestDto> {
  const response = await request<MergeRequestDto>(instance, `/projects/${projectRef}/merge_requests`, {
    method: 'POST',
    token,
    body: payload
  })
  return response.data
}

async function getMergeRequest(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  iid: number
): Promise<MergeRequestDto> {
  const response = await request<MergeRequestDto>(
    instance,
    `/projects/${projectRef}/merge_requests/${iid}`,
    { token }
  )
  return response.data
}

async function mergeRequest(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  iid: number
): Promise<MergeRequestDto> {
  const response = await request<MergeRequestDto>(
    instance,
    `/projects/${projectRef}/merge_requests/${iid}/merge`,
    { method: 'PUT', token, timeoutMs: 60_000 }
  )
  return response.data
}

async function closeMergeRequest(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  iid: number
): Promise<MergeRequestDto> {
  const response = await request<MergeRequestDto>(
    instance,
    `/projects/${projectRef}/merge_requests/${iid}`,
    { method: 'PUT', token, body: { state_event: 'close' } }
  )
  return response.data
}

export async function mergeWithAutoClose(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  iid: number
): Promise<{ merged: boolean; autoClosed: boolean; message: string; state: string; webUrl: string }> {
  let mr = await getMergeRequest(instance, token, projectRef, iid)
  const deadline = Date.now() + 10_000
  while (mr.detailed_merge_status === 'checking' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    mr = await getMergeRequest(instance, token, projectRef, iid)
  }

  try {
    const merged = await mergeRequest(instance, token, projectRef, iid)
    return {
      merged: true,
      autoClosed: false,
      message: '合并成功',
      state: merged.state,
      webUrl: merged.web_url
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    try {
      const closed = await closeMergeRequest(instance, token, projectRef, iid)
      return {
        merged: false,
        autoClosed: true,
        message: `合并失败：${reason}；已自动关闭该 MR`,
        state: closed.state,
        webUrl: closed.web_url
      }
    } catch (closeError) {
      const closeReason = closeError instanceof Error ? closeError.message : String(closeError)
      return {
        merged: false,
        autoClosed: false,
        message: `合并失败：${reason}；自动关闭失败：${closeReason}，请前往 ${mr.web_url} 手动处理`,
        state: mr.state,
        webUrl: mr.web_url
      }
    }
  }
}

const MAX_FILE_SIZE = 1024 * 1024

export async function getFile(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  filePath: string,
  ref: string
): Promise<{ filePath: string; branch: string; content: string }> {
  const response = await request<{ content: string; encoding: string; file_path: string }>(
    instance,
    `/projects/${projectRef}/repository/files/${encodeURIComponent(filePath)}`,
    { token, query: { ref } }
  )
  const buffer = Buffer.from(response.data.content ?? '', response.data.encoding === 'base64' ? 'base64' : 'utf8')
  if (buffer.length > MAX_FILE_SIZE) {
    throw new GitLabError('文件超过 1MB，无法在线编辑')
  }
  if (buffer.includes(0)) {
    throw new GitLabError('检测到二进制文件（包含空字节），无法在线编辑')
  }
  return {
    filePath,
    branch: ref,
    content: buffer.toString('utf8')
  }
}

export async function updateFile(
  instance: GitLabInstance,
  token: string,
  projectRef: string,
  filePath: string,
  branch: string,
  content: string,
  commitMessage: string
): Promise<{ filePath: string; branch: string }> {
  await request<unknown>(
    instance,
    `/projects/${projectRef}/repository/files/${encodeURIComponent(filePath)}`,
    {
      method: 'PUT',
      token,
      body: { branch, content, commit_message: commitMessage }
    }
  )
  return { filePath, branch }
}
