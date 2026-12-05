import { dialog, ipcMain, shell } from 'electron'
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import type {
  ApiResult,
  AppConfig,
  BatchDeleteResultDto,
  ExportResultDto,
  ExportedConfig,
  GitCredential,
  GitRepo,
  ImportResultDto,
  ServerConfig
} from '../../shared/types'
import { clearCommitCache } from '../services/commitCacheService'
import { loadConfig, normalizeImport, saveConfig } from '../services/configService'
import { addLog, clearLogs, listLogs } from '../services/logService'
import * as git from '../services/gitService'
import { GitHttpError } from '../services/gitHttpAdapter'

type Handler = (...args: any[]) => Promise<any>

function wrap<T>(handler: Handler): (...args: any[]) => Promise<ApiResult<T>> {
  return async (_event: Electron.IpcMainInvokeEvent, ...args: any[]) => {
    try {
      const data = (await handler(...args)) as T
      return { ok: true, data }
    } catch (error) {
      return {
        ok: false,
        statusCode: error instanceof GitHttpError ? error.statusCode : undefined,
        message: error instanceof Error ? error.message : String(error)
      }
    }
  }
}

async function withLog<T>(
  meta: { repo: GitRepo; action: string; target: string },
  run: () => Promise<T>,
  successMessage: (data: T) => string
): Promise<T> {
  const start = Date.now()
  try {
    const data = await run()
    await addLog({
      repoName: meta.repo.name,
      repoUrl: meta.repo.repoUrl,
      action: meta.action,
      target: meta.target,
      success: true,
      durationMs: Date.now() - start,
      message: successMessage(data)
    })
    return data
  } catch (error) {
    await addLog({
      repoName: meta.repo.name,
      repoUrl: meta.repo.repoUrl,
      action: meta.action,
      target: meta.target,
      success: false,
      durationMs: Date.now() - start,
      message: error instanceof Error ? error.message : String(error)
    })
    throw error
  }
}

function timestampForFile(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

async function exportConfig(): Promise<ApiResult<ExportResultDto>> {
  try {
    const result = await dialog.showSaveDialog({
      title: '导出仓库配置',
      defaultPath: path.join(
        process.env.USERPROFILE || process.cwd(),
        `git-tool-config-${timestampForFile()}.json`
      ),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) {
      return { ok: true, data: { canceled: true } }
    }
    const config = loadConfig()
    const exported: ExportedConfig = {
      version: '4.0',
      exportedAt: new Date().toISOString(),
      server: config.server,
      repos: config.repos.map(({ localPath, lastDownloadAt, ...rest }) => rest)
    }
    fs.writeFileSync(result.filePath, JSON.stringify(exported, null, 2), 'utf8')
    return { ok: true, data: { canceled: false, filePath: result.filePath } }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

async function importConfig(): Promise<ApiResult<ImportResultDto>> {
  try {
    const result = await dialog.showOpenDialog({
      title: '导入仓库配置',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: true, data: { addedRepos: 0, skipped: 0 } }
    }
    const raw = fs.readFileSync(result.filePaths[0], 'utf8')
    const imported = normalizeImport(JSON.parse(raw))
    const config = loadConfig()

    let addedRepos = 0
    let skipped = 0
    for (const repo of imported.repos) {
      const exists = config.repos.some(
        (item) => item.repoUrl.trim().toLowerCase() === repo.repoUrl.trim().toLowerCase()
      )
      if (exists) {
        skipped += 1
        continue
      }
      config.repos.push({
        ...repo,
        id: randomUUID(),
        isPinned: Boolean(repo.isPinned),
        localPath: null,
        lastDownloadAt: null
      })
      addedRepos += 1
    }

    config.server = imported.server

    if (!config.currentRepoId && config.repos.length > 0) {
      config.currentRepoId = config.repos[0].id
    }
    saveConfig(config)
    return { ok: true, data: { addedRepos, skipped } }
  } catch (error) {
    return { ok: false, message: `导入失败：${error instanceof Error ? error.message : String(error)}` }
  }
}

export function registerHandlers(): void {
  ipcMain.handle('config:load', async () => loadConfig())
  ipcMain.handle('config:save', async (_event, config: AppConfig) => {
    saveConfig(config)
  })
  ipcMain.handle('config:export', async () => exportConfig())
  ipcMain.handle('config:import', async () => importConfig())

  ipcMain.handle('cache:clearCommits', async () => {
    clearCommitCache()
  })

  ipcMain.handle('logs:list', async () => listLogs())
  ipcMain.handle('logs:clear', async () => {
    clearLogs()
  })

  ipcMain.handle('system:selectDirectory', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
  ipcMain.handle('system:selectFile', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择本地文件',
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
  ipcMain.handle('system:openExternal', async (_event, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url)
    }
  })

  ipcMain.handle('git:cancelTask', async (_event, taskId: string) => {
    if (typeof taskId === 'string' && taskId) git.cancelTask(taskId)
  })

  ipcMain.handle(
    'git:diagnoseConnection',
    wrap(async (repoUrl: string, credential: GitCredential, server: ServerConfig) =>
      git.diagnoseConnection(repoUrl, credential, server)
    )
  )

  ipcMain.handle(
    'git:listRefs',
    wrap(async (repo: GitRepo, credential: GitCredential, server: ServerConfig) =>
      git.listRefs(repo, credential, server)
    )
  )
  ipcMain.handle(
    'git:hydrateRefTimes',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        request: { branches: any[]; tags: any[] },
        taskId: string
      ) => git.hydrateRefTimes(repo, credential, server, request, taskId)
    )
  )
  ipcMain.handle(
    'git:listBranchCommits',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        branch: string,
        depth: number,
        taskId: string
      ) => git.listBranchCommits(repo, credential, server, branch, depth, taskId)
    )
  )
  ipcMain.handle(
    'git:createBranch',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        branch: string,
        sourceRef: string
      ) =>
        withLog(
          { repo, action: '新建分支', target: branch },
          () => git.createBranch(repo, credential, server, branch, sourceRef),
          () => `已基于 ${sourceRef} 创建分支 ${branch}`
        )
    )
  )
  ipcMain.handle(
    'git:deleteBranch',
    wrap(
      async (repo: GitRepo, credential: GitCredential, server: ServerConfig, branch: string) =>
        withLog(
          { repo, action: '删除分支', target: branch },
          async () => {
            await git.deleteBranch(repo, credential, server, branch)
            return null
          },
          () => '删除成功'
        )
    )
  )
  ipcMain.handle(
    'git:createTag',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        tagName: string,
        sourceRef: string
      ) =>
        withLog(
          { repo, action: '新建 Tag', target: tagName },
          () => git.createTag(repo, credential, server, tagName, sourceRef),
          () => `已基于 ${sourceRef} 创建 Tag ${tagName}`
        )
    )
  )
  ipcMain.handle(
    'git:deleteTag',
    wrap(
      async (repo: GitRepo, credential: GitCredential, server: ServerConfig, tagName: string) =>
        withLog(
          { repo, action: '删除 Tag', target: tagName },
          async () => {
            await git.deleteTag(repo, credential, server, tagName)
            return null
          },
          () => '删除成功'
        )
    )
  )
  ipcMain.handle(
    'git:batchDeleteTags',
    wrap(
      async (repo: GitRepo, credential: GitCredential, server: ServerConfig, names: string[]) => {
        const start = Date.now()
        let result: BatchDeleteResultDto
        try {
          result = await git.batchDeleteTags(repo, credential, server, names)
          await addLog({
            repoName: repo.name,
            repoUrl: repo.repoUrl,
            action: '批量删除 Tag',
            target: `${names.length} 个 Tag`,
            success: result.failures.length === 0,
            durationMs: Date.now() - start,
            message: `成功 ${result.successCount} 个，失败 ${result.failures.length} 个${
              result.failures.length > 0
                ? `：${result.failures.map((item) => item.name).join('、')}`
                : ''
            }`
          })
        } catch (error) {
          await addLog({
            repoName: repo.name,
            repoUrl: repo.repoUrl,
            action: '批量删除 Tag',
            target: `${names.length} 个 Tag`,
            success: false,
            durationMs: Date.now() - start,
            message: error instanceof Error ? error.message : String(error)
          })
          throw error
        }
        return result
      }
    )
  )
  ipcMain.handle(
    'git:downloadSnapshot',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        ref: string,
        targetDir: string,
        taskId: string
      ) =>
        withLog(
          { repo, action: '下载快照', target: `${ref} → ${targetDir}` },
          () => git.downloadSnapshot(repo, credential, server, ref, targetDir, taskId),
          (data) => `已克隆 ${data.fileCount} 个文件到 ${data.localPath}`
        )
    )
  )
  ipcMain.handle(
    'git:prepareEditorWorkspace',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        ref: string,
        forceRefresh: boolean,
        taskId: string
      ) => git.prepareEditorWorkspace(repo, credential, server, ref, forceRefresh, taskId)
    )
  )
  ipcMain.handle(
    'git:readEditorFile',
    wrap(async (repo: GitRepo, ref: string, filePath: string) =>
      git.readEditorFile(repo, ref, filePath)
    )
  )
  ipcMain.handle(
    'git:updateEditorFile',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        ref: string,
        filePath: string,
        content: string,
        commitMessage: string,
        taskId: string
      ) =>
        withLog(
          { repo, action: '单文件提交', target: `${ref}:${filePath}` },
          () =>
            git.updateEditorFile(
              repo,
              credential,
              server,
              ref,
              filePath,
              content,
              commitMessage,
              taskId
            ),
          () => `已提交到分支 ${ref}`
        )
    )
  )
  ipcMain.handle(
    'git:createEditorFile',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        ref: string,
        filePath: string,
        content: string,
        commitMessage: string,
        taskId: string
      ) =>
        withLog(
          { repo, action: '新建文件', target: `${ref}:${filePath}` },
          () =>
            git.createEditorFile(
              repo,
              credential,
              server,
              ref,
              filePath,
              content,
              commitMessage,
              taskId
            ),
          () => `已新建并提交 ${filePath}`
        )
    )
  )
  ipcMain.handle(
    'git:deleteEditorFile',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        ref: string,
        filePath: string,
        commitMessage: string,
        taskId: string
      ) =>
        withLog(
          { repo, action: '删除文件', target: `${ref}:${filePath}` },
          () => git.deleteEditorFile(repo, credential, server, ref, filePath, commitMessage, taskId),
          () => `已删除并提交 ${filePath}`
        )
    )
  )
  ipcMain.handle(
    'git:uploadReplaceEditorFile',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        ref: string,
        targetFilePath: string,
        localFilePath: string,
        commitMessage: string,
        taskId: string
      ) =>
        withLog(
          { repo, action: '上传替换文件', target: `${ref}:${targetFilePath}` },
          () =>
            git.uploadReplaceEditorFile(
              repo,
              credential,
              server,
              ref,
              targetFilePath,
              localFilePath,
              commitMessage,
              taskId
            ),
          () => `已上传并提交 ${targetFilePath}`
        )
    )
  )
  ipcMain.handle(
    'git:mergeBranch',
    wrap(
      async (
        repo: GitRepo,
        credential: GitCredential,
        server: ServerConfig,
        sourceBranch: string,
        targetBranch: string,
        taskId: string
      ) =>
        withLog(
          { repo, action: '合并分支', target: `${sourceBranch} → ${targetBranch}` },
          () => git.mergeBranch(repo, credential, server, sourceBranch, targetBranch, taskId),
          (data) => data.message
        )
    )
  )
}
