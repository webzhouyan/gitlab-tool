import { dialog, ipcMain, shell } from 'electron'
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import type {
  ApiResult,
  AppConfig,
  ExportResultDto,
  ExportedConfig,
  GitLabInstance,
  ImportResultDto,
  MergeRequestPayload,
  ProjectEntry,
  SyncOptions
} from '../../shared/types'
import { loadConfig, normalizeImport, saveConfig } from '../services/configService'
import { addLog, clearLogs, listLogs } from '../services/logService'
import * as gitlab from '../services/gitlabClient'
import { downloadArchive } from '../services/archiveService'

type Handler = (...args: any[]) => Promise<any>

function wrap<T>(handler: Handler): (...args: any[]) => Promise<ApiResult<T>> {
  return async (_event: Electron.IpcMainInvokeEvent, ...args: any[]) => {
    try {
      const data = (await handler(...args)) as T
      return { ok: true, data }
    } catch (error) {
      return {
        ok: false,
        statusCode: error instanceof gitlab.GitLabError ? error.statusCode : undefined,
        message: error instanceof Error ? error.message : String(error)
      }
    }
  }
}

async function withLog<T>(
  meta: { instance: GitLabInstance; projectPath?: string; action: string; target: string },
  run: () => Promise<T>,
  successMessage: (data: T) => string
): Promise<T> {
  const start = Date.now()
  try {
    const data = await run()
    await addLog({
      instanceName: meta.instance.name,
      projectPath: meta.projectPath,
      action: meta.action,
      target: meta.target,
      success: true,
      durationMs: Date.now() - start,
      message: successMessage(data)
    })
    return data
  } catch (error) {
    await addLog({
      instanceName: meta.instance.name,
      projectPath: meta.projectPath,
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
      title: '导出配置',
      defaultPath: path.join(
        process.env.USERPROFILE || process.cwd(),
        `gitlab-tool-config-${timestampForFile()}.json`
      ),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) {
      return { ok: true, data: { canceled: true } }
    }
    const config = loadConfig()
    const exported: ExportedConfig = {
      version: '2.1',
      exportedAt: new Date().toISOString(),
      instances: config.instances,
      projects: config.projects.map(({ localPath, lastDownloadAt, ...rest }) => rest)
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
      title: '导入配置',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: true, data: { addedInstances: 0, addedProjects: 0, skipped: 0 } }
    }
    const raw = fs.readFileSync(result.filePaths[0], 'utf8')
    const imported = normalizeImport(JSON.parse(raw))
    const config = loadConfig()

    const idMap = new Map<string, string>()
    let addedInstances = 0
    let skipped = 0

    for (const instance of imported.instances) {
      const importedBaseUrl = instance.baseUrl.replace(/\/+$/, '')
      const existing = config.instances.find(
        (item) => item.baseUrl.replace(/\/+$/, '').toLowerCase() === importedBaseUrl.toLowerCase()
      )
      if (existing) {
        idMap.set(instance.id, existing.id)
        skipped += 1
      } else {
        const nextId = randomUUID()
        config.instances.push({ ...instance, id: nextId, baseUrl: importedBaseUrl })
        idMap.set(instance.id, nextId)
        addedInstances += 1
      }
    }

    let addedProjects = 0
    for (const project of imported.projects) {
      const mappedInstanceId = idMap.get(project.instanceId) ?? project.instanceId
      if (!config.instances.some((item) => item.id === mappedInstanceId)) {
        skipped += 1
        continue
      }
      const exists = config.projects.some(
        (item) => item.instanceId === mappedInstanceId && item.projectPath === project.projectPath
      )
      if (exists) {
        skipped += 1
        continue
      }
      config.projects.push({
        ...project,
        id: randomUUID(),
        instanceId: mappedInstanceId,
        isPinned: project.isPinned ?? false,
        localPath: null,
        lastDownloadAt: null
      })
      addedProjects += 1
    }

    saveConfig(config)
    return { ok: true, data: { addedInstances, addedProjects, skipped } }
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
  ipcMain.handle('system:openExternal', async (_event, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url)
    }
  })

  ipcMain.handle(
    'gitlab:testInstance',
    wrap(async (instance: GitLabInstance) => gitlab.testInstance(instance))
  )
  ipcMain.handle(
    'gitlab:verifyToken',
    wrap(async (instance: GitLabInstance, token: string) => gitlab.verifyToken(instance, token))
  )
  ipcMain.handle(
    'gitlab:getProject',
    wrap(async (instance: GitLabInstance, token: string, projectRef: string) =>
      gitlab.getProject(instance, token, projectRef)
    )
  )
  ipcMain.handle(
    'gitlab:syncProjects',
    wrap(async (instance: GitLabInstance, token: string, options: SyncOptions) =>
      gitlab.syncProjects(instance, token, options)
    )
  )
  ipcMain.handle(
    'gitlab:searchProjects',
    wrap(async (instance: GitLabInstance, token: string, keyword: string) =>
      gitlab.searchProjects(instance, token, keyword)
    )
  )
  ipcMain.handle(
    'gitlab:downloadArchive',
    wrap(
      async (
        instance: GitLabInstance,
        token: string,
        project: ProjectEntry,
        ref: string,
        targetDir: string
      ) =>
        withLog(
          {
            instance,
            projectPath: project.projectPath,
            action: '下载快照',
            target: `${project.projectPath}@${ref}`
          },
          () => downloadArchive(instance, token, project, ref, targetDir),
          (data) => `已解压 ${data.fileCount} 个文件到 ${data.localPath}`
        )
    )
  )
  ipcMain.handle(
    'gitlab:listBranches',
    wrap(async (instance: GitLabInstance, token: string, project: ProjectEntry) =>
      gitlab.listBranches(instance, token, gitlab.resolveProjectRef(project))
    )
  )
  ipcMain.handle(
    'gitlab:createBranch',
    wrap(
      async (
        instance: GitLabInstance,
        token: string,
        project: ProjectEntry,
        branch: string,
        ref: string
      ) =>
        withLog(
          { instance, projectPath: project.projectPath, action: '新建分支', target: branch },
          () => gitlab.createBranch(instance, token, gitlab.resolveProjectRef(project), branch, ref),
          () => `已基于 ${ref} 创建分支 ${branch}`
        )
    )
  )
  ipcMain.handle(
    'gitlab:deleteBranch',
    wrap(
      async (instance: GitLabInstance, token: string, project: ProjectEntry, branch: string) =>
        withLog(
          { instance, projectPath: project.projectPath, action: '删除分支', target: branch },
          async () => {
            await gitlab.deleteBranch(instance, token, gitlab.resolveProjectRef(project), branch)
            return null
          },
          () => '删除成功'
        )
    )
  )
  ipcMain.handle(
    'gitlab:listTags',
    wrap(async (instance: GitLabInstance, token: string, project: ProjectEntry) =>
      gitlab.listTags(instance, token, gitlab.resolveProjectRef(project))
    )
  )
  ipcMain.handle(
    'gitlab:listTree',
    wrap(
      async (instance: GitLabInstance, token: string, project: ProjectEntry, ref: string) =>
        gitlab.listRepositoryTree(instance, token, gitlab.resolveProjectRef(project), ref)
    )
  )
  ipcMain.handle(
    'gitlab:createTag',
    wrap(
      async (
        instance: GitLabInstance,
        token: string,
        project: ProjectEntry,
        tagName: string,
        ref: string
      ) =>
        withLog(
          { instance, projectPath: project.projectPath, action: '新建 Tag', target: tagName },
          () => gitlab.createTag(instance, token, gitlab.resolveProjectRef(project), tagName, ref),
          () => `已基于 ${ref} 创建 Tag ${tagName}`
        )
    )
  )
  ipcMain.handle(
    'gitlab:deleteTag',
    wrap(
      async (instance: GitLabInstance, token: string, project: ProjectEntry, tagName: string) =>
        withLog(
          { instance, projectPath: project.projectPath, action: '删除 Tag', target: tagName },
          async () => {
            await gitlab.deleteTag(instance, token, gitlab.resolveProjectRef(project), tagName)
            return null
          },
          () => '删除成功'
        )
    )
  )
  ipcMain.handle(
    'gitlab:batchDeleteTags',
    wrap(
      async (instance: GitLabInstance, token: string, project: ProjectEntry, names: string[]) => {
        const start = Date.now()
        const failures: Array<{ name: string; reason: string }> = []
        let successCount = 0
        for (const name of names) {
          try {
            await gitlab.deleteTag(instance, token, gitlab.resolveProjectRef(project), name)
            successCount += 1
          } catch (error) {
            failures.push({
              name,
              reason: error instanceof Error ? error.message : String(error)
            })
          }
        }
        await addLog({
          instanceName: instance.name,
          projectPath: project.projectPath,
          action: '批量删除 Tag',
          target: `${names.length} 个 Tag`,
          success: failures.length === 0,
          durationMs: Date.now() - start,
          message: `成功 ${successCount} 个，失败 ${failures.length} 个${
            failures.length > 0 ? `：${failures.map((item) => item.name).join('、')}` : ''
          }`
        })
        return { successCount, failures }
      }
    )
  )
  ipcMain.handle(
    'gitlab:createMergeRequest',
    wrap(
      async (
        instance: GitLabInstance,
        token: string,
        project: ProjectEntry,
        payload: MergeRequestPayload
      ) =>
        withLog(
          {
            instance,
            projectPath: project.projectPath,
            action: '创建 MR',
            target: `${payload.source_branch} → ${payload.target_branch}`
          },
          () =>
            gitlab.createMergeRequest(instance, token, gitlab.resolveProjectRef(project), payload),
          (data) => `已创建 !${data.iid} ${data.title}`
        )
    )
  )
  ipcMain.handle(
    'gitlab:mergeWithAutoClose',
    wrap(
      async (instance: GitLabInstance, token: string, project: ProjectEntry, iid: number) => {
        const start = Date.now()
        try {
          const result = await gitlab.mergeWithAutoClose(
            instance,
            token,
            gitlab.resolveProjectRef(project),
            iid
          )
          await addLog({
            instanceName: instance.name,
            projectPath: project.projectPath,
            action: '合并 MR',
            target: `!${iid}`,
            success: result.merged,
            durationMs: Date.now() - start,
            message: result.message
          })
          return result
        } catch (error) {
          await addLog({
            instanceName: instance.name,
            projectPath: project.projectPath,
            action: '合并 MR',
            target: `!${iid}`,
            success: false,
            durationMs: Date.now() - start,
            message: error instanceof Error ? error.message : String(error)
          })
          throw error
        }
      }
    )
  )
  ipcMain.handle(
    'gitlab:getFile',
    wrap(
      async (
        instance: GitLabInstance,
        token: string,
        project: ProjectEntry,
        filePath: string,
        ref: string
      ) => gitlab.getFile(instance, token, gitlab.resolveProjectRef(project), filePath, ref)
    )
  )
  ipcMain.handle(
    'gitlab:updateFile',
    wrap(
      async (
        instance: GitLabInstance,
        token: string,
        project: ProjectEntry,
        filePath: string,
        branch: string,
        content: string,
        commitMessage: string
      ) =>
        withLog(
          { instance, projectPath: project.projectPath, action: '单文件提交', target: filePath },
          () =>
            gitlab.updateFile(
              instance,
              token,
              gitlab.resolveProjectRef(project),
              filePath,
              branch,
              content,
              commitMessage
            ),
          () => `已提交到分支 ${branch}`
        )
    )
  )
}
