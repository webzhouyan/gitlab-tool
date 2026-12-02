import fs from 'fs'
import os from 'os'
import path from 'path'
import { randomUUID } from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import AdmZip from 'adm-zip'
import { fetch as undiciFetch } from 'undici'
import type { DownloadResultDto, GitLabInstance, ProjectEntry } from '../../shared/types'
import {
  agentFor,
  buildApiUrl,
  buildHeaders,
  describeNetworkError,
  extractServerMessageSafe,
  GitLabError,
  resolveProjectRef,
  statusTextOf
} from './gitlabClient'

export async function downloadArchive(
  instance: GitLabInstance,
  token: string,
  project: ProjectEntry,
  ref: string,
  targetDir: string
): Promise<DownloadResultDto> {
  const projectRef = resolveProjectRef(project)
  const url = buildApiUrl(instance, `/projects/${projectRef}/repository/archive.zip`, { sha: ref })
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gitlab-tool-'))
  const zipPath = path.join(tempDir, `${randomUUID()}.zip`)
  const targetRoot = path.resolve(targetDir)
  const targetExistedBefore = fs.existsSync(targetRoot)

  try {
    let response: Awaited<ReturnType<typeof undiciFetch>>
    try {
      response = await undiciFetch(url, {
        headers: buildHeaders(token),
        dispatcher: agentFor(instance),
        signal: AbortSignal.timeout(5 * 60 * 1000)
      })
    } catch (error) {
      throw new GitLabError(describeNetworkError(error))
    }

    if (!response.ok || !response.body) {
      let serverMessage: string | undefined
      try {
        const text = await response.text()
        serverMessage = extractServerMessageSafe(text)
      } catch {
        /* ignore */
      }
      throw new GitLabError(
        `${statusTextOf(response.status)}${serverMessage ? `：${serverMessage}` : ''}`,
        response.status
      )
    }

    await pipeline(Readable.fromWeb(response.body as never), fs.createWriteStream(zipPath))

    if (!fs.existsSync(targetRoot)) {
      fs.mkdirSync(targetRoot, { recursive: true })
    }

    const fileCount = extractWithStripTopLevel(zipPath, targetRoot)
    return { localPath: targetRoot, fileCount }
  } catch (error) {
    try {
      if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true })
    } catch {
      /* ignore */
    }
    if (!targetExistedBefore) {
      try {
        fs.rmSync(targetRoot, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
      throw error
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new GitLabError(`${message}（目标目录已存在，可能有部分文件残留：${targetRoot}）`)
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}

function extractWithStripTopLevel(zipPath: string, targetRoot: string): number {
  const zip = new AdmZip(zipPath)
  const fileEntries = zip.getEntries().filter((entry) => !entry.isDirectory)
  if (fileEntries.length === 0) {
    throw new GitLabError('下载的压缩包中没有文件')
  }

  const firstSegment = fileEntries[0].entryName.split('/')[0]
  const hasCommonRoot = fileEntries.every((entry) => entry.entryName.startsWith(`${firstSegment}/`))
  const prefix = hasCommonRoot ? `${firstSegment}/` : ''
  let fileCount = 0

  for (const entry of fileEntries) {
    const normalizedName = entry.entryName.replace(/\\/g, '/')
    const relative = prefix ? normalizedName.slice(prefix.length) : normalizedName
    if (!relative) continue
    const segments = relative.split('/').filter(Boolean)
    if (segments.length === 0) continue
    if (segments.includes('.git')) continue

    const destination = path.resolve(targetRoot, segments.join('/'))
    if (destination !== targetRoot && !destination.startsWith(targetRoot + path.sep)) {
      throw new GitLabError('检测到不安全的压缩包路径（可能为 Zip Slip 攻击），已终止解压')
    }

    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.writeFileSync(destination, entry.getData())
    fileCount += 1
  }

  return fileCount
}
