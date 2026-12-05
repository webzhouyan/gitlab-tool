import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi, ProgressEvent } from '../shared/types'

const api: AppApi = {
  config: {
    load: () => ipcRenderer.invoke('config:load'),
    save: (config) => ipcRenderer.invoke('config:save', config),
    export: () => ipcRenderer.invoke('config:export'),
    import: () => ipcRenderer.invoke('config:import')
  },
  cache: {
    clearCommits: () => ipcRenderer.invoke('cache:clearCommits')
  },
  logs: {
    list: () => ipcRenderer.invoke('logs:list'),
    clear: () => ipcRenderer.invoke('logs:clear')
  },
  system: {
    selectDirectory: () => ipcRenderer.invoke('system:selectDirectory'),
    selectFile: () => ipcRenderer.invoke('system:selectFile'),
    openExternal: (url) => ipcRenderer.invoke('system:openExternal', url)
  },
  git: {
    onProgress: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: ProgressEvent): void =>
        callback(payload)
      ipcRenderer.on('git:progress', listener)
      return () => ipcRenderer.removeListener('git:progress', listener)
    },
    cancelTask: (taskId) => ipcRenderer.invoke('git:cancelTask', taskId),
    diagnoseConnection: (repoUrl, credential, server) =>
      ipcRenderer.invoke('git:diagnoseConnection', repoUrl, credential, server),
    listRefs: (repo, credential, server) =>
      ipcRenderer.invoke('git:listRefs', repo, credential, server),
    hydrateRefTimes: (repo, credential, server, request, taskId) =>
      ipcRenderer.invoke('git:hydrateRefTimes', repo, credential, server, request, taskId),
    listBranchCommits: (repo, credential, server, branch, depth, taskId) =>
      ipcRenderer.invoke('git:listBranchCommits', repo, credential, server, branch, depth, taskId),
    createBranch: (repo, credential, server, branch, sourceRef) =>
      ipcRenderer.invoke('git:createBranch', repo, credential, server, branch, sourceRef),
    deleteBranch: (repo, credential, server, branch) =>
      ipcRenderer.invoke('git:deleteBranch', repo, credential, server, branch),
    createTag: (repo, credential, server, tagName, sourceRef) =>
      ipcRenderer.invoke('git:createTag', repo, credential, server, tagName, sourceRef),
    deleteTag: (repo, credential, server, tagName) =>
      ipcRenderer.invoke('git:deleteTag', repo, credential, server, tagName),
    batchDeleteTags: (repo, credential, server, names) =>
      ipcRenderer.invoke('git:batchDeleteTags', repo, credential, server, names),
    downloadSnapshot: (repo, credential, server, ref, targetDir, taskId) =>
      ipcRenderer.invoke(
        'git:downloadSnapshot',
        repo,
        credential,
        server,
        ref,
        targetDir,
        taskId
      ),
    prepareEditorWorkspace: (repo, credential, server, ref, forceRefresh, taskId) =>
      ipcRenderer.invoke(
        'git:prepareEditorWorkspace',
        repo,
        credential,
        server,
        ref,
        forceRefresh,
        taskId
      ),
    readEditorFile: (repo, ref, filePath) =>
      ipcRenderer.invoke('git:readEditorFile', repo, ref, filePath),
    updateEditorFile: (repo, credential, server, ref, filePath, content, commitMessage, taskId) =>
      ipcRenderer.invoke(
        'git:updateEditorFile',
        repo,
        credential,
        server,
        ref,
        filePath,
        content,
        commitMessage,
        taskId
      ),
    createEditorFile: (repo, credential, server, ref, filePath, content, commitMessage, taskId) =>
      ipcRenderer.invoke(
        'git:createEditorFile',
        repo,
        credential,
        server,
        ref,
        filePath,
        content,
        commitMessage,
        taskId
      ),
    deleteEditorFile: (repo, credential, server, ref, filePath, commitMessage, taskId) =>
      ipcRenderer.invoke(
        'git:deleteEditorFile',
        repo,
        credential,
        server,
        ref,
        filePath,
        commitMessage,
        taskId
      ),
    uploadReplaceEditorFile: (
      repo,
      credential,
      server,
      ref,
      targetFilePath,
      localFilePath,
      commitMessage,
      taskId
    ) =>
      ipcRenderer.invoke(
        'git:uploadReplaceEditorFile',
        repo,
        credential,
        server,
        ref,
        targetFilePath,
        localFilePath,
        commitMessage,
        taskId
      ),
    mergeBranch: (repo, credential, server, sourceBranch, targetBranch, taskId) =>
      ipcRenderer.invoke(
        'git:mergeBranch',
        repo,
        credential,
        server,
        sourceBranch,
        targetBranch,
        taskId
      )
  }
}

contextBridge.exposeInMainWorld('api', api)
