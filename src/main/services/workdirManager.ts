import fs from 'fs'
import { promises as fsp } from 'fs'
import os from 'os'
import path from 'path'
import { createHash, randomUUID } from 'crypto'

export function getWorkRoot(): string {
  return path.join(os.tmpdir(), 'git-tool-work')
}

export async function withTempWorkdir<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const root = getWorkRoot()
  await fsp.mkdir(root, { recursive: true })
  const dir = path.join(root, `temp-${randomUUID()}`)
  await fsp.mkdir(dir, { recursive: true })
  try {
    return await run(dir)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function editorDirName(repoUrl: string, ref: string): string {
  const hash = createHash('sha1').update(`${repoUrl}\n${ref}`).digest('hex').slice(0, 20)
  return `editor-${hash}`
}

export function getEditorDir(repoUrl: string, ref: string): string {
  return path.join(getWorkRoot(), editorDirName(repoUrl, ref))
}

export function editorDirExists(repoUrl: string, ref: string): boolean {
  return fs.existsSync(getEditorDir(repoUrl, ref))
}

export async function ensureEditorDir(
  repoUrl: string,
  ref: string,
  forceRefresh: boolean
): Promise<string> {
  const dir = getEditorDir(repoUrl, ref)
  if (forceRefresh) {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
  await fsp.mkdir(dir, { recursive: true })
  return dir
}

export async function removeEditorDir(repoUrl: string, ref: string): Promise<void> {
  await fsp.rm(getEditorDir(repoUrl, ref), { recursive: true, force: true }).catch(() => undefined)
}

export async function cleanupStaleWorkdirs(): Promise<void> {
  const root = getWorkRoot()
  try {
    const entries = await fsp.readdir(root, { withFileTypes: true })
    await Promise.all(
      entries.map((entry) =>
        fsp.rm(path.join(root, entry.name), { recursive: true, force: true }).catch(() => undefined)
      )
    )
  } catch {
    /* 目录不存在时无需清理 */
  }
}

export function cleanupAllWorkdirsSync(): void {
  try {
    fs.rmSync(getWorkRoot(), { recursive: true, force: true })
  } catch {
    /* 退出时尽力清理 */
  }
}
