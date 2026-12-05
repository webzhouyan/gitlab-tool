export type CredentialRole = 'readonly' | 'dev' | 'release'

export interface ServerConfig {
  baseUrl?: string
  ignoreSslErrors: boolean
  protectedBranchPatterns: string[]
}

export interface GitCredential {
  id: string
  name: string
  role: CredentialRole
  username: string
  token: string
  authorName: string
  authorEmail: string
  remark?: string
}

export interface GitRepo {
  id: string
  name: string
  repoUrl: string
  defaultBranch?: string | null
  isPinned: boolean
  localPath?: string | null
  lastDownloadAt?: string | null
}

export interface CommitMeta {
  sha: string
  timestamp: number
  author: string
  email?: string
  message: string
}

export interface RefItem {
  name: string
  sha: string
  isDefault?: boolean
  isProtectedLocal?: boolean
  commit?: CommitMeta | null
}

export interface DiagnosticResult {
  ok: boolean
  finalUrl: string
  statusCode?: number
  durationMs: number
  redirects: Array<{ from: string; to: string; statusCode: number }>
  message: string
}

export interface OperationLogEntry {
  id: string
  timestamp: string
  repoName: string
  repoUrl?: string
  action: string
  target: string
  success: boolean
  durationMs: number
  message: string
}

export interface AppConfig {
  server: ServerConfig
  credentials: GitCredential[]
  repos: GitRepo[]
  currentCredentialId?: string | null
  currentRepoId?: string | null
}

export interface ExportedConfig {
  version: string
  exportedAt: string
  server: ServerConfig
  repos: GitRepo[]
}

export type PageKey =
  | 'branches'
  | 'tags'
  | 'merge'
  | 'file-editor'
  | 'repos'
  | 'credentials'
  | 'logs'

export interface GitRefsResult {
  defaultBranch: string | null
  branches: RefItem[]
  tags: RefItem[]
}

export interface HydrateRefsRequest {
  branches: RefItem[]
  tags: RefItem[]
}

export interface HydratedRef {
  type: 'branch' | 'tag'
  name: string
  commit: CommitMeta
}

export interface HydrateRefsResult {
  items: HydratedRef[]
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

export interface MergeBranchResult {
  merged: boolean
  message: string
  sourceBranch: string
  targetBranch: string
}

export interface ImportResultDto {
  addedRepos: number
  skipped: number
}

export interface ExportResultDto {
  canceled: boolean
  filePath?: string
}

export interface ProgressEvent {
  taskId: string
  phase: string
  loaded: number
  total?: number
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
  cache: {
    clearCommits(): Promise<void>
  }
  logs: {
    list(): Promise<OperationLogEntry[]>
    clear(): Promise<void>
  }
  system: {
    selectDirectory(): Promise<string | null>
    selectFile(): Promise<string | null>
    openExternal(url: string): Promise<void>
  }
  git: {
    onProgress(callback: (event: ProgressEvent) => void): () => void
    cancelTask(taskId: string): Promise<void>
    diagnoseConnection(
      repoUrl: string,
      credential: GitCredential,
      server: ServerConfig
    ): Promise<ApiResult<DiagnosticResult>>
    listRefs(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig
    ): Promise<ApiResult<GitRefsResult>>
    hydrateRefTimes(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      request: HydrateRefsRequest,
      taskId: string
    ): Promise<ApiResult<HydrateRefsResult>>
    listBranchCommits(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      branch: string,
      depth: number,
      taskId: string
    ): Promise<ApiResult<CommitMeta[]>>
    createBranch(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      branch: string,
      sourceRef: string
    ): Promise<ApiResult<RefItem>>
    deleteBranch(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      branch: string
    ): Promise<ApiResult<null>>
    createTag(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      tagName: string,
      sourceRef: string
    ): Promise<ApiResult<RefItem>>
    deleteTag(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      tagName: string
    ): Promise<ApiResult<null>>
    batchDeleteTags(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      names: string[]
    ): Promise<ApiResult<BatchDeleteResultDto>>
    downloadSnapshot(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      ref: string,
      targetDir: string,
      taskId: string
    ): Promise<ApiResult<DownloadResultDto>>
    prepareEditorWorkspace(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      ref: string,
      forceRefresh: boolean,
      taskId: string
    ): Promise<ApiResult<RepositoryTreeResult>>
    readEditorFile(
      repo: GitRepo,
      ref: string,
      filePath: string
    ): Promise<ApiResult<FileContentDto>>
    updateEditorFile(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      ref: string,
      filePath: string,
      content: string,
      commitMessage: string,
      taskId: string
    ): Promise<ApiResult<CommitResultDto>>
    createEditorFile(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      ref: string,
      filePath: string,
      content: string,
      commitMessage: string,
      taskId: string
    ): Promise<ApiResult<CommitResultDto>>
    deleteEditorFile(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      ref: string,
      filePath: string,
      commitMessage: string,
      taskId: string
    ): Promise<ApiResult<CommitResultDto>>
    uploadReplaceEditorFile(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      ref: string,
      targetFilePath: string,
      localFilePath: string,
      commitMessage: string,
      taskId: string
    ): Promise<ApiResult<CommitResultDto>>
    mergeBranch(
      repo: GitRepo,
      credential: GitCredential,
      server: ServerConfig,
      sourceBranch: string,
      targetBranch: string,
      taskId: string
    ): Promise<ApiResult<MergeBranchResult>>
  }
}
