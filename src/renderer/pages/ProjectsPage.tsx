import { useMemo, useState } from 'react'
import {
  Copy,
  Download,
  FolderGit2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { SimpleSelect } from '@/components/ui/simple-select'
import { Combobox } from '@/components/ui/combobox'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAppStore, useCurrentInstance, useCurrentToken } from '@/store/useAppStore'
import type { BranchDto, ProjectDto, ProjectEntry } from '@shared/types'
import { copyText, formatTime, nowIso, uuid } from '@/lib/utils'

export function ProjectsPage(): React.JSX.Element {
  const currentInstance = useCurrentInstance()
  const currentToken = useCurrentToken()
  const instances = useAppStore((state) => state.config.instances)
  const projects = useAppStore((state) => state.config.projects)
  const currentProjectId = useAppStore((state) => state.config.currentProjectId)
  const applyConfig = useAppStore((state) => state.applyConfig)
  const setCurrentProject = useAppStore((state) => state.setCurrentProject)
  const setPage = useAppStore((state) => state.setPage)

  const [query, setQuery] = useState('')
  const [pinnedOnly, setPinnedOnly] = useState(false)

  const [syncOpen, setSyncOpen] = useState(false)
  const [syncOptions, setSyncOptions] = useState({ minAccessLevel30: true, excludeArchived: true })
  const [syncing, setSyncing] = useState(false)

  const [searchOpen, setSearchOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [searchResults, setSearchResults] = useState<ProjectDto[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [searching, setSearching] = useState(false)
  const [importing, setImporting] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ProjectEntry | null>(null)
  const [form, setForm] = useState({
    name: '',
    projectPath: '',
    defaultBranch: '',
    instanceId: ''
  })
  const [saving, setSaving] = useState(false)

  const [downloadTarget, setDownloadTarget] = useState<ProjectEntry | null>(null)
  const [downloadBranches, setDownloadBranches] = useState<BranchDto[]>([])
  const [downloadRef, setDownloadRef] = useState('')
  const [downloadDir, setDownloadDir] = useState('')
  const [loadingBranches, setLoadingBranches] = useState(false)
  const [downloading, setDownloading] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState<ProjectEntry | null>(null)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)

  const instanceProjects = useMemo(
    () => projects.filter((item) => item.instanceId === currentInstance?.id),
    [projects, currentInstance?.id]
  )

  const filtered = useMemo(() => {
    const kw = query.trim().toLowerCase()
    const list = instanceProjects
      .filter((item) => !pinnedOnly || item.isPinned)
      .filter(
        (item) =>
          !kw ||
          item.name.toLowerCase().includes(kw) ||
          item.projectPath.toLowerCase().includes(kw)
      )
    return list.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
      return a.name.localeCompare(b.name, 'zh-CN')
    })
  }, [instanceProjects, query, pinnedOnly])

  if (!currentInstance) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="仓库管理" />
        <EmptyState
          icon={<FolderGit2 />}
          title="请先选择实例"
          description="仓库隶属于某个 GitLab 实例，请先在顶部选择实例或前往实例管理添加。"
          actionLabel="前往实例管理"
          onAction={() => setPage('instances')}
        />
      </div>
    )
  }

  const mergeProjects = (list: ProjectDto[], updateExisting: boolean): { added: number; updated: number } => {
    let added = 0
    let updated = 0
    applyConfig((config) => {
      const next = [...config.projects]
      for (const dto of list) {
        const index = next.findIndex(
          (item) =>
            item.instanceId === currentInstance.id &&
            ((item.gitlabProjectId != null && item.gitlabProjectId === dto.id) ||
              item.projectPath === dto.path_with_namespace)
        )
        if (index >= 0) {
          if (!updateExisting) {
            updated += 1
            continue
          }
          next[index] = {
            ...next[index],
            gitlabProjectId: dto.id,
            name: dto.name,
            projectPath: dto.path_with_namespace,
            defaultBranch: dto.default_branch,
            visibility: dto.visibility,
            lastValid: true,
            lastValidAt: nowIso()
          }
          updated += 1
        } else {
          next.push({
            id: uuid(),
            gitlabProjectId: dto.id,
            name: dto.name,
            projectPath: dto.path_with_namespace,
            instanceId: currentInstance.id,
            defaultBranch: dto.default_branch,
            visibility: dto.visibility,
            isPinned: false,
            lastValid: true,
            lastValidAt: nowIso(),
            localPath: null,
            lastDownloadAt: null
          })
          added += 1
        }
      }
      return { ...config, projects: next }
    })
    return { added, updated }
  }

  const handleSync = async (): Promise<void> => {
    if (!currentToken) return toast.error('请先在顶部选择 Token')
    setSyncing(true)
    try {
      const result = await window.api.gitlab.syncProjects(currentInstance, currentToken.token, syncOptions)
      if (!result.ok) return toast.error(result.message)
      const { added, updated } = mergeProjects(result.data, true)
      toast.success(`同步完成：新增 ${added} 个，更新 ${updated} 个仓库`)
      setSyncOpen(false)
    } finally {
      setSyncing(false)
    }
  }

  const handleSearch = async (): Promise<void> => {
    if (!currentToken) return toast.error('请先在顶部选择 Token')
    if (!keyword.trim()) return toast.error('请输入搜索关键字')
    setSearching(true)
    try {
      const result = await window.api.gitlab.searchProjects(
        currentInstance,
        currentToken.token,
        keyword.trim()
      )
      if (!result.ok) return toast.error(result.message)
      setSearchResults(result.data)
      setSelectedIds(new Set())
      if (result.data.length === 0) toast.info('没有搜索到仓库')
    } finally {
      setSearching(false)
    }
  }

  const handleImportSelected = (): void => {
    const list = searchResults.filter((item) => selectedIds.has(item.id))
    if (list.length === 0) return toast.error('请至少选择一个仓库')
    setImporting(true)
    const { added, updated } = mergeProjects(list, false)
    setImporting(false)
    toast.success(`导入完成：新增 ${added} 个，跳过 ${updated} 个已存在仓库`)
    setSearchOpen(false)
    setSearchResults([])
    setSelectedIds(new Set())
    setKeyword('')
  }

  const openCreate = (): void => {
    setEditing(null)
    setForm({ name: '', projectPath: '', defaultBranch: 'main', instanceId: currentInstance.id })
    setFormOpen(true)
  }

  const openEdit = (project: ProjectEntry): void => {
    setEditing(project)
    setForm({
      name: project.name,
      projectPath: project.projectPath,
      defaultBranch: project.defaultBranch ?? '',
      instanceId: project.instanceId
    })
    setFormOpen(true)
  }

  const handleSaveForm = (): void => {
    const name = form.name.trim()
    const projectPath = form.projectPath.trim().replace(/^\/+|\/+$/g, '')
    if (!name) return toast.error('请填写仓库名称')
    if (!projectPath) return toast.error('请填写项目路径（如 group/project）')
    if (!form.instanceId) return toast.error('请选择所属实例')

    setSaving(true)
    applyConfig((config) => {
      if (editing) {
        return {
          ...config,
          projects: config.projects.map((item) =>
            item.id === editing.id
              ? {
                  ...item,
                  name,
                  projectPath,
                  defaultBranch: form.defaultBranch.trim() || null,
                  instanceId: form.instanceId,
                  gitlabProjectId:
                    item.projectPath === projectPath ? item.gitlabProjectId : null
                }
              : item
          )
        }
      }
      return {
        ...config,
        projects: [
          ...config.projects,
          {
            id: uuid(),
            gitlabProjectId: null,
            name,
            projectPath,
            instanceId: form.instanceId,
            defaultBranch: form.defaultBranch.trim() || null,
            visibility: null,
            isPinned: false,
            lastValid: null,
            lastValidAt: null,
            localPath: null,
            lastDownloadAt: null
          }
        ]
      }
    })
    setSaving(false)
    setFormOpen(false)
    toast.success(editing ? '仓库已更新' : '仓库已添加')
  }

  const togglePin = (project: ProjectEntry): void => {
    applyConfig((config) => ({
      ...config,
      projects: config.projects.map((item) =>
        item.id === project.id ? { ...item, isPinned: !item.isPinned } : item
      )
    }))
  }

  const refreshMetadata = async (project: ProjectEntry): Promise<void> => {
    if (!currentToken) return toast.error('请先在顶部选择 Token')
    setRefreshingId(project.id)
    try {
      const ref = project.gitlabProjectId ? String(project.gitlabProjectId) : project.projectPath
      const result = await window.api.gitlab.getProject(currentInstance, currentToken.token, ref)
      if (!result.ok) {
        applyConfig((config) => ({
          ...config,
          projects: config.projects.map((item) =>
            item.id === project.id
              ? { ...item, lastValid: false, lastValidAt: nowIso() }
              : item
          )
        }))
        toast.error(result.message)
        return
      }
      applyConfig((config) => ({
        ...config,
        projects: config.projects.map((item) =>
          item.id === project.id
            ? {
                ...item,
                gitlabProjectId: result.data.id,
                name: result.data.name,
                projectPath: result.data.path_with_namespace,
                defaultBranch: result.data.default_branch,
                visibility: result.data.visibility,
                lastValid: true,
                lastValidAt: nowIso()
              }
            : item
        )
      }))
      toast.success('仓库元信息已刷新')
    } finally {
      setRefreshingId(null)
    }
  }

  const openDownload = async (project: ProjectEntry): Promise<void> => {
    if (!currentToken) return toast.error('请先在顶部选择 Token')
    setDownloadTarget(project)
    setDownloadBranches([])
    setDownloadRef(project.defaultBranch ?? '')
    setDownloadDir(project.localPath ?? '')
    setLoadingBranches(true)
    try {
      const result = await window.api.gitlab.listBranches(currentInstance, currentToken.token, project)
      if (result.ok) {
        setDownloadBranches(result.data)
        const fallback =
          project.defaultBranch ||
          result.data.find((branch) => branch.default)?.name ||
          result.data[0]?.name ||
          'main'
        setDownloadRef(fallback)
      } else {
        toast.error(result.message)
      }
    } finally {
      setLoadingBranches(false)
    }
  }

  const chooseDirectory = async (): Promise<void> => {
    const dir = await window.api.system.selectDirectory()
    if (dir) setDownloadDir(dir)
  }

  const handleDownload = async (): Promise<void> => {
    if (!downloadTarget || !currentToken) return
    if (!downloadRef.trim()) return toast.error('请填写分支或 Tag')
    if (!downloadDir.trim()) return toast.error('请选择保存目录')
    setDownloading(true)
    try {
      const result = await window.api.gitlab.downloadArchive(
        currentInstance,
        currentToken.token,
        downloadTarget,
        downloadRef.trim(),
        downloadDir.trim()
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      applyConfig((config) => ({
        ...config,
        projects: config.projects.map((item) =>
          item.id === downloadTarget.id
            ? {
                ...item,
                localPath: result.data.localPath,
                lastDownloadAt: nowIso(),
                lastValid: true,
                lastValidAt: nowIso()
              }
            : item
        )
      }))
      toast.success(`下载完成：共 ${result.data.fileCount} 个文件`)
      setDownloadTarget(null)
    } finally {
      setDownloading(false)
    }
  }

  const confirmDelete = (): void => {
    if (!deleteTarget) return
    applyConfig((config) => ({
      ...config,
      projects: config.projects.filter((item) => item.id !== deleteTarget.id),
      currentProjectId:
        config.currentProjectId === deleteTarget.id ? null : config.currentProjectId
    }))
    setDeleteTarget(null)
    toast.success('仓库已删除')
  }

  const copyPath = async (path: string): Promise<void> => {
    if (await copyText(path)) toast.success('路径已复制')
    else toast.error('复制失败')
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="仓库管理"
        description={`当前实例：${currentInstance.name}，星标仓库将置顶显示`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setSyncOpen(true)}>
              <RefreshCw />
              同步全部仓库
            </Button>
            <Button variant="outline" size="sm" onClick={() => setSearchOpen(true)}>
              <Search />
              搜索导入
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus />
              手动新增
            </Button>
          </>
        }
      />

      <div className="mb-3 flex items-center gap-4">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按名称或路径搜索"
          className="h-8 max-w-xs"
        />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={pinnedOnly} onCheckedChange={setPinnedOnly} />
          仅看星标
        </label>
      </div>

      {instanceProjects.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 />}
          title="当前实例下还没有仓库"
          description="可通过「同步全部仓库」批量拉取，或使用「搜索导入」「手动新增」添加仓库。"
          actionLabel="同步全部仓库"
          onAction={() => setSyncOpen(true)}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[56px]">星标</TableHead>
                <TableHead className="w-[170px]">名称</TableHead>
                <TableHead>项目路径</TableHead>
                <TableHead className="w-[120px]">默认分支</TableHead>
                <TableHead className="w-[100px]">验证状态</TableHead>
                <TableHead className="w-[210px]">本地快照</TableHead>
                <TableHead className="w-[150px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((project) => (
                <ContextMenu key={project.id}>
                  <ContextMenuTrigger asChild>
                    <TableRow data-state={project.id === currentProjectId ? 'selected' : undefined}>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => togglePin(project)}
                      title={project.isPinned ? '取消星标' : '设为星标'}
                      className="text-muted-foreground transition-colors hover:text-amber-500"
                    >
                      <Star
                        className={
                          project.isPinned ? 'h-4 w-4 fill-amber-400 text-amber-400' : 'h-4 w-4'
                        }
                      />
                    </button>
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate">{project.name}</span>
                      {project.id === currentProjectId && (
                        <Badge variant="default" className="shrink-0">
                          当前
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {project.projectPath}
                  </TableCell>
                  <TableCell className="text-xs">{project.defaultBranch || '-'}</TableCell>
                  <TableCell>
                    {project.lastValid === true ? (
                      <Badge variant="success">有效</Badge>
                    ) : project.lastValid === false ? (
                      <Badge variant="destructive">无效</Badge>
                    ) : (
                      <Badge variant="outline">未验证</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {project.localPath ? (
                      <button
                        type="button"
                        className="flex max-w-[200px] items-center gap-1 text-left text-muted-foreground hover:text-foreground"
                        title={`${project.localPath}\n最近下载：${formatTime(project.lastDownloadAt)}`}
                        onClick={() => void copyPath(project.localPath as string)}
                      >
                        <Copy className="h-3 w-3 shrink-0" />
                        <span className="truncate">{project.localPath}</span>
                      </button>
                    ) : (
                      <span className="text-muted-foreground">未下载</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="下载快照"
                        onClick={() => void openDownload(project)}
                      >
                        <Download />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="刷新元信息"
                        disabled={refreshingId === project.id}
                        onClick={() => void refreshMetadata(project)}
                      >
                        <RefreshCw className={refreshingId === project.id ? 'animate-spin' : ''} />
                      </Button>
                      <Button variant="ghost" size="icon" title="编辑" onClick={() => openEdit(project)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="删除"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => setDeleteTarget(project)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                    </TableRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => void setCurrentProject(project.id)}>
                      设为当前仓库
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => togglePin(project)}>
                      {project.isPinned ? '取消星标' : '设为星标'}
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => void openDownload(project)}>
                      下载代码快照
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void refreshMetadata(project)}>
                      刷新元信息
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void copyPath(project.projectPath)}>
                      复制项目路径
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => openEdit(project)}>编辑</ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteTarget(project)}
                    >
                      删除
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                    没有匹配的仓库
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={syncOpen} onOpenChange={setSyncOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>同步全部仓库</DialogTitle>
            <DialogDescription>
              将分页拉取当前 Token 可见的全部仓库并合并到本地，已有仓库的本地路径与星标状态会保留。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={syncOptions.minAccessLevel30}
                onCheckedChange={(checked) =>
                  setSyncOptions({ ...syncOptions, minAccessLevel30: checked === true })
                }
              />
              仅同步有写权限的仓库（min_access_level=30）
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={syncOptions.excludeArchived}
                onCheckedChange={(checked) =>
                  setSyncOptions({ ...syncOptions, excludeArchived: checked === true })
                }
              />
              排除已归档仓库（archived=false）
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSyncOpen(false)} disabled={syncing}>
              取消
            </Button>
            <Button onClick={() => void handleSync()} disabled={syncing}>
              {syncing ? '同步中...' : '开始同步'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>搜索导入仓库</DialogTitle>
            <DialogDescription>按关键字搜索当前实例下可访问的仓库，勾选后批量导入。</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleSearch()
              }}
              placeholder="输入仓库关键字"
              className="h-8"
            />
            <Button size="sm" onClick={() => void handleSearch()} disabled={searching}>
              {searching ? '搜索中...' : '搜索'}
            </Button>
          </div>
          <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border p-1">
            {searchResults.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                暂无搜索结果，请输入关键字搜索
              </div>
            ) : (
              searchResults.map((item) => (
                <label
                  key={item.id}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent"
                >
                  <Checkbox
                    checked={selectedIds.has(item.id)}
                    onCheckedChange={(checked) => {
                      const next = new Set(selectedIds)
                      if (checked === true) next.add(item.id)
                      else next.delete(item.id)
                      setSelectedIds(next)
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.name}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {item.path_with_namespace}
                    </span>
                  </span>
                  {item.default_branch && (
                    <Badge variant="outline">{item.default_branch}</Badge>
                  )}
                </label>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSearchOpen(false)}>
              取消
            </Button>
            <Button onClick={handleImportSelected} disabled={importing || selectedIds.size === 0}>
              {importing ? '导入中...' : `导入选中（${selectedIds.size}）`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? '编辑仓库' : '手动新增仓库'}</DialogTitle>
            <DialogDescription>项目路径格式如 group/subgroup/project。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>所属实例</Label>
              <SimpleSelect
                value={form.instanceId}
                onChange={(value) => setForm({ ...form, instanceId: value })}
                options={instances.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="选择实例"
              />
            </div>
            <div className="space-y-1.5">
              <Label>仓库名称</Label>
              <Input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="如：订单服务"
              />
            </div>
            <div className="space-y-1.5">
              <Label>项目路径</Label>
              <Input
                value={form.projectPath}
                onChange={(event) => setForm({ ...form, projectPath: event.target.value })}
                placeholder="group/subgroup/project"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>默认分支（可选）</Label>
              <Input
                value={form.defaultBranch}
                onChange={(event) => setForm({ ...form, defaultBranch: event.target.value })}
                placeholder="main"
                className="font-mono"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              取消
            </Button>
            <Button onClick={handleSaveForm} disabled={saving}>
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={downloadTarget !== null} onOpenChange={(open) => !open && setDownloadTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>下载代码快照</DialogTitle>
            <DialogDescription>
              仓库：{downloadTarget?.projectPath}。将下载 zip 并剥离顶层目录后解压。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>分支 / Tag</Label>
              <Combobox
                value={downloadRef || null}
                onChange={(value) => setDownloadRef(value ?? '')}
                options={downloadBranches.map((branch) => ({
                  value: branch.name,
                  label: branch.name,
                  description: branch.default ? '默认分支' : branch.commit?.short_id
                }))}
                placeholder={loadingBranches ? '加载分支中...' : '选择或输入分支 / Tag'}
                allowCustom
                emptyText="暂无分支，可直接输入"
              />
            </div>
            <div className="space-y-1.5">
              <Label>保存目录</Label>
              <div className="flex gap-2">
                <Input value={downloadDir} readOnly placeholder="请选择保存目录" className="font-mono text-xs" />
                <Button variant="outline" size="sm" className="h-9 shrink-0" onClick={() => void chooseDirectory()}>
                  选择目录
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDownloadTarget(null)} disabled={downloading}>
              取消
            </Button>
            <Button onClick={() => void handleDownload()} disabled={downloading || loadingBranches}>
              {downloading ? '下载中...' : '开始下载'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除仓库"
        description={`确认从本地移除仓库「${deleteTarget?.name ?? ''}」？不会影响 GitLab 服务端。`}
        confirmText="删除"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  )
}
