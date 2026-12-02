import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi } from '../shared/types'

const api: AppApi = {
  config: {
    load: () => ipcRenderer.invoke('config:load'),
    save: (config) => ipcRenderer.invoke('config:save', config),
    export: () => ipcRenderer.invoke('config:export'),
    import: () => ipcRenderer.invoke('config:import')
  },
  logs: {
    list: () => ipcRenderer.invoke('logs:list'),
    clear: () => ipcRenderer.invoke('logs:clear')
  },
  system: {
    selectDirectory: () => ipcRenderer.invoke('system:selectDirectory'),
    openExternal: (url) => ipcRenderer.invoke('system:openExternal', url)
  },
  gitlab: {
    testInstance: (instance) => ipcRenderer.invoke('gitlab:testInstance', instance),
    verifyToken: (instance, token) => ipcRenderer.invoke('gitlab:verifyToken', instance, token),
    getProject: (instance, token, projectRef) =>
      ipcRenderer.invoke('gitlab:getProject', instance, token, projectRef),
    syncProjects: (instance, token, options) =>
      ipcRenderer.invoke('gitlab:syncProjects', instance, token, options),
    searchProjects: (instance, token, keyword) =>
      ipcRenderer.invoke('gitlab:searchProjects', instance, token, keyword),
    downloadArchive: (instance, token, project, ref, targetDir) =>
      ipcRenderer.invoke('gitlab:downloadArchive', instance, token, project, ref, targetDir),
    listBranches: (instance, token, project) =>
      ipcRenderer.invoke('gitlab:listBranches', instance, token, project),
    createBranch: (instance, token, project, branch, ref) =>
      ipcRenderer.invoke('gitlab:createBranch', instance, token, project, branch, ref),
    deleteBranch: (instance, token, project, branch) =>
      ipcRenderer.invoke('gitlab:deleteBranch', instance, token, project, branch),
    listTags: (instance, token, project) =>
      ipcRenderer.invoke('gitlab:listTags', instance, token, project),
    listTree: (instance, token, project, ref) =>
      ipcRenderer.invoke('gitlab:listTree', instance, token, project, ref),
    createTag: (instance, token, project, tagName, ref) =>
      ipcRenderer.invoke('gitlab:createTag', instance, token, project, tagName, ref),
    deleteTag: (instance, token, project, tagName) =>
      ipcRenderer.invoke('gitlab:deleteTag', instance, token, project, tagName),
    batchDeleteTags: (instance, token, project, names) =>
      ipcRenderer.invoke('gitlab:batchDeleteTags', instance, token, project, names),
    createMergeRequest: (instance, token, project, payload) =>
      ipcRenderer.invoke('gitlab:createMergeRequest', instance, token, project, payload),
    mergeWithAutoClose: (instance, token, project, iid) =>
      ipcRenderer.invoke('gitlab:mergeWithAutoClose', instance, token, project, iid),
    getFile: (instance, token, project, filePath, ref) =>
      ipcRenderer.invoke('gitlab:getFile', instance, token, project, filePath, ref),
    updateFile: (instance, token, project, filePath, branch, content, commitMessage) =>
      ipcRenderer.invoke(
        'gitlab:updateFile',
        instance,
        token,
        project,
        filePath,
        branch,
        content,
        commitMessage
      )
  }
}

contextBridge.exposeInMainWorld('api', api)
