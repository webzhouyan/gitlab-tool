import { Agent, request } from 'undici'
import { STATUS_CODES } from 'http'
import type { GitHttpRequest, GitHttpResponse, HttpClient } from 'isomorphic-git'
import type { DiagnosticResult, GitCredential, ServerConfig } from '../../shared/types'

export class GitHttpError extends Error {
  statusCode?: number

  constructor(message: string, statusCode?: number) {
    super(message)
    this.name = 'GitHttpError'
    this.statusCode = statusCode
  }
}

interface RedirectHop {
  status: number
  from: string
  to: string
}

interface RawResponse {
  status: number
  headers: Record<string, string>
  body: Buffer
  finalUrl: string
  redirects: RedirectHop[]
  method: 'GET' | 'POST'
}

const MAX_REDIRECTS = 5
const REDIRECT_STATUSES = [301, 302, 303, 307, 308]

function authHeader(credential: GitCredential): string {
  const username = credential.username.trim() || 'oauth2'
  return `Basic ${Buffer.from(`${username}:${credential.token}`).toString('base64')}`
}

async function collectBody(
  body: AsyncIterable<Uint8Array> | Uint8Array | string | undefined
): Promise<Buffer | undefined> {
  if (!body) return undefined
  if (typeof body === 'string') return Buffer.from(body)
  if (body instanceof Uint8Array) return Buffer.from(body)
  const chunks: Buffer[] = []
  for await (const chunk of body) {
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

function normalizeHeaders(headers: Record<string, string | string[] | undefined>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue
    result[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value
  }
  return result
}

function statusMessage(status: number, fallback: string): string {
  switch (status) {
    case 401:
      return '认证失败（401）：请检查用户名与 Token 是否有该仓库的读取权限'
    case 403:
      return '无权限（403）：Token 权限不足，或目标分支受保护策略限制'
    case 404:
      return '仓库不存在或无权访问（404）：请检查仓库 URL 与凭据权限'
    case 504:
      return '网关超时（504）：请检查内网 Git 网关、反向代理或网络连通性'
    default:
      return `HTTP ${status}：${fallback || '请求失败'}`
  }
}

function failureMessage(base: string, finalUrl: string, redirects: RedirectHop[]): string {
  const lines = [base, `最终请求地址：${finalUrl}`]
  if (redirects.length > 0) {
    lines.push(
      '重定向链路：',
      ...redirects.map((hop, index) => `  ${index + 1}. ${hop.status} ${hop.from} → ${hop.to}`)
    )
  }
  return lines.join('\n')
}

function abortError(): GitHttpError {
  return new GitHttpError('操作已取消')
}

async function sendWithRedirects(
  input: { url: string; method?: string; headers?: Record<string, string | string[] | undefined>; body?: Buffer },
  credential: GitCredential,
  server: ServerConfig,
  signal?: AbortSignal
): Promise<RawResponse> {
  let currentUrl = input.url
  let method = ((input.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET') as 'GET' | 'POST'
  let body = input.body
  const redirects: RedirectHop[] = []

  const startOrigin = (() => {
    try {
      return new URL(currentUrl).origin
    } catch {
      return ''
    }
  })()

  const agent = new Agent({
    connect: { rejectUnauthorized: !server.ignoreSslErrors }
  })

  try {
    for (let attempt = 0; attempt <= MAX_REDIRECTS; attempt += 1) {
      if (signal?.aborted) throw abortError()

      const headers: Record<string, string> = {}
      for (const [key, value] of Object.entries(input.headers || {})) {
        if (value !== undefined) headers[key.toLowerCase()] = String(value)
      }

      let origin = startOrigin
      try {
        origin = new URL(currentUrl).origin
      } catch {
        /* keep start origin */
      }
      if (origin === startOrigin) {
        headers.authorization = authHeader(credential)
      }

      let response
      try {
        response = await request(currentUrl, {
          method,
          headers,
          body: body ? Buffer.from(body) : undefined,
          dispatcher: agent,
          maxRedirections: 0,
          signal
        })
      } catch (error) {
        if (signal?.aborted) throw abortError()
        throw new GitHttpError(
          failureMessage(
            `网络请求失败：${error instanceof Error ? error.message : String(error)}`,
            currentUrl,
            redirects
          )
        )
      }

      const status = response.statusCode
      const responseHeaders = normalizeHeaders(
        response.headers as Record<string, string | string[] | undefined>
      )

      if (REDIRECT_STATUSES.includes(status)) {
        const rawLocation = responseHeaders.location
        await response.body.dump().catch(() => undefined)
        if (!rawLocation) {
          throw new GitHttpError(
            failureMessage(`服务端返回 ${status} 但缺少 Location 响应头`, currentUrl, redirects),
            status
          )
        }
        let nextUrl: string
        try {
          nextUrl = new URL(rawLocation, currentUrl).toString()
        } catch {
          throw new GitHttpError(
            failureMessage(`无法解析重定向地址：${rawLocation}`, currentUrl, redirects),
            status
          )
        }
        redirects.push({ status, from: currentUrl, to: nextUrl })
        if (attempt === MAX_REDIRECTS) {
          throw new GitHttpError(
            failureMessage(`重定向次数超过 ${MAX_REDIRECTS} 次`, currentUrl, redirects),
            status
          )
        }
        if (status === 303 || ((status === 301 || status === 302) && method !== 'GET')) {
          method = 'GET'
          body = undefined
        }
        currentUrl = nextUrl
        continue
      }

      const bytes = Buffer.from(await response.body.arrayBuffer())
      return { status, headers: responseHeaders, body: bytes, finalUrl: currentUrl, redirects, method }
    }

    throw new GitHttpError(failureMessage('请求失败', currentUrl, redirects))
  } finally {
    await agent.close().catch(() => undefined)
  }
}

export function createGitHttpClient(
  credential: GitCredential,
  server: ServerConfig,
  signal?: AbortSignal
): HttpClient {
  const http: HttpClient = {
    async request(input: GitHttpRequest): Promise<GitHttpResponse> {
      const body = await collectBody(
        input.body as AsyncIterable<Uint8Array> | Uint8Array | string | undefined
      )
      const response = await sendWithRedirects(
        { url: input.url, method: input.method, headers: input.headers, body },
        credential,
        server,
        signal
      )

      if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 504) {
        throw new GitHttpError(
          failureMessage(
            statusMessage(response.status, STATUS_CODES[response.status] || ''),
            response.finalUrl,
            response.redirects
          ),
          response.status
        )
      }

      if (response.status < 200 || response.status >= 300) {
        throw new GitHttpError(
          failureMessage(
            statusMessage(response.status, STATUS_CODES[response.status] || ''),
            response.finalUrl,
            response.redirects
          ),
          response.status
        )
      }

      return {
        url: response.finalUrl,
        method: response.method,
        headers: response.headers,
        body: (async function* () {
          yield new Uint8Array(response.body)
        })(),
        statusCode: response.status,
        statusMessage: STATUS_CODES[response.status] || ''
      }
    }
  }

  return http
}

export async function diagnoseConnection(
  repoUrl: string,
  credential: GitCredential,
  server: ServerConfig,
  signal?: AbortSignal
): Promise<DiagnosticResult> {
  const target = `${repoUrl.replace(/\/+$/, '')}/info/refs?service=git-upload-pack`
  const start = Date.now()
  try {
    const response = await sendWithRedirects({ url: target, method: 'GET' }, credential, server, signal)
    const durationMs = Date.now() - start
    const ok = response.status >= 200 && response.status < 300
    return {
      ok,
      finalUrl: response.finalUrl,
      statusCode: response.status,
      durationMs,
      redirects: response.redirects.map((hop) => ({
        from: hop.from,
        to: hop.to,
        statusCode: hop.status
      })),
      message: ok
        ? `连接成功（HTTP ${response.status}，耗时 ${durationMs} ms）`
        : failureMessage(
            statusMessage(response.status, STATUS_CODES[response.status] || ''),
            response.finalUrl,
            response.redirects
          )
    }
  } catch (error) {
    const durationMs = Date.now() - start
    if (signal?.aborted) {
      return {
        ok: false,
        finalUrl: target,
        durationMs,
        redirects: [],
        message: '操作已取消'
      }
    }
    return {
      ok: false,
      finalUrl: target,
      durationMs,
      redirects: [],
      message: error instanceof Error ? error.message : String(error)
    }
  }
}
