export interface GitLabInstance {
  id: string
  name: string
  baseUrl: string
  ignoreSslErrors: boolean
}

export interface TokenEntry {
  id: string
  name: string
  token: string
  instanceId: string
  remark?: string
  lastValid?: boolean | null
  lastValidAt?: string | null
}

export interface ProjectEntry {
  id: string
  gitlabProjectId?: number | null
  name: string
  projectPath: string
  instanceId: string
  defaultBranch?: string | null
  visibility?: string | null
  isPinned: boolean
  lastValid?: boolean | null
  lastValidAt?: string | null
  localPath?: string | null
  lastDownloadAt?: string | null
}

export interface OperationLogEntry {
  id: string
  timestamp: string
  instanceName: string
  projectPath?: string
  action: string
  target: string
  success: boolean
  durationMs: number
  message: string
}

export interface AppConfig {
  instances: GitLabInstance[]
  tokens: TokenEntry[]
  projects: ProjectEntry[]
  currentInstanceId?: string | null
  currentTokenId?: string | null
  currentProjectId?: string | null
}

export interface ExportedConfig {
  version: string
  exportedAt: string
  instances: GitLabInstance[]
  projects: Array<Omit<ProjectEntry, 'localPath' | 'lastDownloadAt'>>
}

export type PageKey =
  | 'branches'
  | 'tags'
  | 'merge-requests'
  | 'file-editor'
  | 'projects'
  | 'tokens'
  | 'instances'
  | 'logs'

export interface UserDto {
  id: number
  username: string
  name: string
}

export interface ProjectDto {
  id: number
  name: string
  path_with_namespace: string
  default_branch: string | null
  visibility: string
  archived: boolean
  web_url: string
}

export interface CommitDto {
  id: string
  short_id: string
  title?: string
  author_name?: string
  authored_date?: string
  committed_date?: string
  created_at?: string
}

export interface BranchDto {
  name: string
  default: boolean
  protected: boolean
  merged?: boolean
  commit: CommitDto | null
}

export interface TagDto {
  name: string
  message: string | null
  protected: boolean
  commit: CommitDto | null
}

export interface RepositoryTreeItem {
  id: string
  name: string
  type: 'tree' | 'blob'
  path: string
  mode: string
}

export interface RepositoryTreeResult {
  items: RepositoryTreeItem[]
  truncated: boolean
}

export interface MergeRequestDto {
  id: number
  iid: number
  title: string
  state: string
  source_branch: string
  target_branch: string
  web_url: string
  detailed_merge_status?: string
  merge_status?: string
}

export interface MergeResultDto {
  merged: boolean
  autoClosed: boolean
  message: string
  state: string
  webUrl: string
}

export interface DownloadResultDto {
  localPath: string
  fileCount: number
}

export interface FileContentDto {
  filePath: string
  branch: string
  content: string
}

export interface CommitResultDto {
  filePath: string
  branch: string
}

export interface BatchDeleteResultDto {
  successCount: number
  failures: Array<{ name: string; reason: string }>
}

export interface SyncOptions {
  minAccessLevel30: boolean
  excludeArchived: boolean
}

export interface ImportResultDto {
  addedInstances: number
  addedProjects: number
  skipped: number
}

export interface ExportResultDto {
  canceled: boolean
  filePath?: string
}

export interface MergeRequestPayload {
  source_branch: string
  target_branch: string
  title: string
  description: string
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; statusCode?: number; message: string }

export interface AppApi {
  config: {
    load(): Promise<AppConfig>
    save(config: AppConfig): Promise<void>
    export(): Promise<ApiResult<ExportResultDto>>
    import(): Promise<ApiResult<ImportResultDto>>
  }
  logs: {
    list(): Promise<OperationLogEntry[]>
    clear(): Promise<void>
  }
  system: {
    selectDirectory(): Promise<string | null>
    openExternal(url: string): Promise<void>
  }
  gitlab: {
    testInstance(instance: GitLabInstance): Promise<ApiResult<{ status: number }>>
    verifyToken(instance: GitLabInstance, token: string): Promise<ApiResult<UserDto>>
    getProject(
      instance: GitLabInstance,
      token: string,
      projectRef: string
    ): Promise<ApiResult<ProjectDto>>
    syncProjects(
      instance: GitLabInstance,
      token: string,
      options: SyncOptions
    ): Promise<ApiResult<ProjectDto[]>>
    searchProjects(
      instance: GitLabInstance,
      token: string,
      keyword: string
    ): Promise<ApiResult<ProjectDto[]>>
    downloadArchive(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      ref: string,
      targetDir: string
    ): Promise<ApiResult<DownloadResultDto>>
    listBranches(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry
    ): Promise<ApiResult<BranchDto[]>>
    createBranch(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      branch: string,
      ref: string
    ): Promise<ApiResult<BranchDto>>
    deleteBranch(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      branch: string
    ): Promise<ApiResult<null>>
    listTags(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry
    ): Promise<ApiResult<TagDto[]>>
    listTree(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      ref: string
    ): Promise<ApiResult<RepositoryTreeResult>>
    createTag(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      tagName: string,
      ref: string
    ): Promise<ApiResult<TagDto>>
    deleteTag(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      tagName: string
    ): Promise<ApiResult<null>>
    batchDeleteTags(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      names: string[]
    ): Promise<ApiResult<BatchDeleteResultDto>>
    createMergeRequest(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      payload: MergeRequestPayload
    ): Promise<ApiResult<MergeRequestDto>>
    mergeWithAutoClose(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      iid: number
    ): Promise<ApiResult<MergeResultDto>>
    getFile(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      filePath: string,
      ref: string
    ): Promise<ApiResult<FileContentDto>>
    updateFile(
      instance: GitLabInstance,
      token: string,
      project: ProjectEntry,
      filePath: string,
      branch: string,
      content: string,
      commitMessage: string
    ): Promise<ApiResult<CommitResultDto>>
  }
}
