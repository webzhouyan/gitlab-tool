import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Copy,
  Download,
  FolderGit2,
  Loader2,
  Pencil,
  Plus,
  Star,
  Trash2,
  Upload,
  X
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
import { Combobox } from '@/components/ui/combobox'
import { Textarea } from '@/components/ui/textarea'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  useAppStore,
  useCurrentCredential
} from '@/store/useAppStore'
import type { DiagnosticResult, GitRefsResult, GitRepo } from '@shared/types'
import { copyText, formatTime, uuid } from '@/lib/utils'

function repoNameFromUrl(repoUrl: string): string {
  try {
    const url = new URL(repoUrl)
    const segments = url.pathname.split('/').filter(Boolean)
    const last = segments[segments.length - 1] ?? url.hostname
    return decodeURIComponent(last).replace(/\.git$/i, '') || url.hostname
  } catch {
    return repoUrl
  }
}

function resolveRepoUrl(baseUrl: string | undefined, input: string): string {
  const raw = input.trim()
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw)) return raw
  const base = (baseUrl ?? '').trim().replace(/\/+$/, '')
  if (!base) return raw
  if (raw.startsWith('/')) return `${base}${raw}`
  return `${base}/${raw}`
}

export function ProjectsPage(): React.JSX.Element {
  const repoList = useAppStore((state) => state.config.repos)
  const server = useAppStore((state) => state.config.server)
  const currentRepoId = useAppStore((state) => state.config.currentRepoId)
  const credential = useCurrentCredential()
  const applyConfig = useAppStore((state) => state.applyConfig)
  const setCurrentRepo = useAppStore((state) => state.setCurrentRepo)
  const reloadConfig = useAppStore((state) => state.reloadConfig)

  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<GitRepo | null>(null)
  const [form, setForm] = useState({ name: '', repoUrl: '', defaultBranch: '' })
  const [saving, setSaving] = useState(false)

  const [batchOpen, setBatchOpen] = useState(false)
  const [batchText, setBatchText] = useState('')

  const [downloadTarget, setDownloadTarget] = useState<GitRepo | null>(null)
  const [downloadRefs, setDownloadRefs] = useState<GitRefsResult | null>(null)
  const [downloadRef, setDownloadRef] = useState('')
  const [downloadDir, setDownloadDir] = useState('')
  const [loadingRefs, setLoadingRefs] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadTaskId, setDownloadTaskId] = useState<string | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<string | null>(null)
  const downloadTaskRef = useRef<string | null>(null)

  const [diagnoseTarget, setDiagnoseTarget] = useState<GitRepo | null>(null)
  const [diagnosing, setDiagnosing] = useState(false)
  const [diagnoseResult, setDiagnoseResult] = useState<DiagnosticResult | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<GitRepo | null>(null)

  useEffect(() => {
    downloadTaskRef.current = downloadTaskId
  }, [downloadTaskId])

  useEffect(() => {
    return window.api.git.onProgress((event) => {
      if (event.taskId === downloadTaskRef.current) {
        setDownloadProgress(
          `${event.phase} ${event.loaded}${event.total ? `/${event.total}` : ''}`.trim()
        )
      }
    })
  }, [])

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return [...repoList]
      .filter(
        (item) =>
          !keyword ||
          item.name.toLowerCase().includes(keyword) ||
          item.repoUrl.toLowerCase().includes(keyword)
      )
      .sort((left, right) => {
        if (left.isPinned !== right.isPinned) return left.isPinned ? -1 : 1
        return left.name.localeCompare(right.name, 'zh-CN')
      })
  }, [repoList, query])

  const openCreate = (): void => {
    setEditing(null)
    setForm({ name: '', repoUrl: '', defaultBranch: '' })
    setFormOpen(true)
  }

  const openEdit = (repo: GitRepo): void => {
    setEditing(repo)
    setForm({
      name: repo.name,
      repoUrl: repo.repoUrl,
      defaultBranch: repo.defaultBranch ?? ''
    })
    setFormOpen(true)
  }

  const handleSave = async (): Promise<void> => {
    const name = form.name.trim()
    const repoUrl = form.repoUrl.trim()
    if (!name) return toast.error('请填写仓库名称')
    if (!/^https?:\/\/[^\s]+$/i.test(repoUrl)) {
      return toast.error('仓库地址必须以 http:// 或 https:// 开头')
    }

    const candidate: GitRepo = {
      id: editing?.id ?? uuid(),
      name,
      repoUrl,
      defaultBranch: form.defaultBranch.trim() || null,
      isPinned: editing?.isPinned ?? false,
      localPath: editing?.localPath ?? null,
      lastDownloadAt: editing?.lastDownloadAt ?? null
    }

    setSaving(true)
    try {
      let defaultBranch = candidate.defaultBranch
      if (credential) {
        const result = await window.api.git.listRefs(candidate, credential, server)
        if (result.ok) {
          defaultBranch = result.data.defaultBranch ?? defaultBranch
        }
      }
      const next: GitRepo = { ...candidate, defaultBranch }
      applyConfig((config) => ({
        ...config,
        repos: editing
          ? config.repos.map((item) => (item.id === next.id ? next : item))
          : [...config.repos, next],
        currentRepoId: config.currentRepoId ?? next.id
      }))
      toast.success(editing ? '仓库已更新' : '仓库已添加')
      setFormOpen(false)
    } finally {
      setSaving(false)
    }
  }

  const handleBatchImport = (): void => {
    const lines = batchText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (lines.length === 0) return toast.error('请至少输入一个仓库 URL')

    let added = 0
    let skipped = 0
    applyConfig((config) => {
      const next = [...config.repos]
      for (const line of lines) {
        const rawUrl = resolveRepoUrl(config.server.baseUrl, line)
        if (!/^https?:\/\/[^\s]+$/i.test(rawUrl)) {
          skipped += 1
          continue
        }
        if (next.some((item) => item.repoUrl.toLowerCase() === rawUrl.toLowerCase())) {
          skipped += 1
          continue
        }
        next.push({
          id: uuid(),
          name: repoNameFromUrl(rawUrl),
          repoUrl: rawUrl,
          defaultBranch: null,
          isPinned: false,
          localPath: null,
          lastDownloadAt: null
        })
        added += 1
      }
      return {
        ...config,
        repos: next,
        currentRepoId: config.currentRepoId ?? next[0]?.id ?? null
      }
    })
    setBatchOpen(false)
    setBatchText('')
    toast.success(`导入完成：新增 ${added} 个，跳过 ${skipped} 个`)
  }

  const togglePin = (repo: GitRepo): void => {
    applyConfig((config) => ({
      ...config,
      repos: config.repos.map((item) =>
        item.id === repo.id ? { ...item, isPinned: !item.isPinned } : item
      )
    }))
  }

  const openDownload = async (repo: GitRepo): Promise<void> => {
    if (!credential) return toast.error('请先在顶部选择凭据')
    setDownloadTarget(repo)
    setDownloadRefs(null)
    setDownloadRef(repo.defaultBranch ?? '')
    setDownloadDir(repo.localPath ?? '')
    setDownloadProgress(null)
    setLoadingRefs(true)
    try {
      const result = await window.api.git.listRefs(repo, credential, server)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setDownloadRefs(result.data)
      setDownloadRef(
        repo.defaultBranch ||
          result.data.defaultBranch ||
          result.data.branches[0]?.name ||
          result.data.tags[0]?.name ||
          'main'
      )
    } finally {
      setLoadingRefs(false)
    }
  }

  const chooseDirectory = async (): Promise<void> => {
    const dir = await window.api.system.selectDirectory()
    if (dir) setDownloadDir(dir)
  }

  const handleDownload = async (): Promise<void> => {
    if (!downloadTarget || !downloadRef.trim()) return toast.error('请选择分支或 Tag')
    if (!downloadDir.trim()) return toast.error('请选择保存目录')
    if (!credential) return toast.error('请先在顶部选择凭据')

    const taskId = uuid()
    setDownloadTaskId(taskId)
    setDownloading(true)
    setDownloadProgress('准备下载')
    try {
      const result = await window.api.git.downloadSnapshot(
        downloadTarget,
        credential,
        server,
        downloadRef.trim(),
        downloadDir.trim(),
        taskId
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      applyConfig((config) => ({
        ...config,
        repos: config.repos.map((item) =>
          item.id === downloadTarget.id
            ? {
                ...item,
                localPath: result.data.localPath,
                lastDownloadAt: new Date().toISOString()
              }
            : item
        )
      }))
      toast.success(`下载完成：共 ${result.data.fileCount} 个文件`)
      setDownloadTarget(null)
    } finally {
      setDownloading(false)
      setDownloadTaskId(null)
      setDownloadProgress(null)
    }
  }

  const cancelDownload = async (): Promise<void> => {
    if (!downloadTaskId) return
    await window.api.git.cancelTask(downloadTaskId)
    setDownloadProgress('正在取消...')
  }

  const openDiagnose = async (repo: GitRepo): Promise<void> => {
    if (!credential) return toast.error('请先在顶部选择凭据')
    setDiagnoseTarget(repo)
    setDiagnoseResult(null)
    setDiagnosing(true)
    try {
      const result = await window.api.git.diagnoseConnection(repo.repoUrl, credential, server)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setDiagnoseResult(result.data)
    } finally {
      setDiagnosing(false)
    }
  }

  const handleExport = async (): Promise<void> => {
    const result = await window.api.config.export()
    if (!result.ok) return toast.error(result.message)
    if (result.data.canceled) return
    toast.success(`配置已导出：${result.data.filePath}`)
  }

  const handleImport = async (): Promise<void> => {
    const result = await window.api.config.import()
    if (!result.ok) return toast.error(result.message)
    await reloadConfig()
    const { addedRepos, skipped } = result.data
    if (addedRepos === 0 && skipped === 0) return toast.info('未导入任何仓库')
    toast.success(`导入完成：新增仓库 ${addedRepos} 个，跳过 ${skipped} 个`)
  }

  const confirmDelete = (): void => {
    if (!deleteTarget) return
    applyConfig((config) => ({
      ...config,
      repos: config.repos.filter((item) => item.id !== deleteTarget.id),
      currentRepoId: config.currentRepoId === deleteTarget.id ? null : config.currentRepoId
    }))
    setDeleteTarget(null)
    toast.success('仓库已删除')
  }

  const copyTextValue = async (value: string): Promise<void> => {
    if (await copyText(value)) toast.success('已复制')
    else toast.error('复制失败')
  }

  const refOptions = [
    ...(downloadRefs?.branches ?? []).map((branch) => ({
      value: branch.name,
      label: branch.name,
      description: branch.isDefault ? '默认分支' : branch.sha.slice(0, 8)
    })),
    ...(downloadRefs?.tags ?? []).map((tag) => ({
      value: tag.name,
      label: tag.name,
      description: `Tag · ${tag.sha.slice(0, 8)}`
    }))
  ]

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="仓库管理"
        description={`共 ${repoList.length} 个仓库，星标仓库将置顶显示`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void handleImport()}>
              <Upload />
              导入配置
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handleExport()}>
              <Download />
              导出配置
            </Button>
            <Button variant="outline" size="sm" onClick={() => setBatchOpen(true)}>
              <Upload />
              批量导入 URL
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus />
              新增仓库
            </Button>
          </>
        }
      />

      <div className="mb-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按名称或仓库地址搜索"
          className="h-8 max-w-sm"
        />
      </div>

      {repoList.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 />}
          title="还没有配置仓库"
          description="可手动新增仓库，或批量导入一行一个的 Git URL 清单。"
          actionLabel="新增仓库"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[56px]">星标</TableHead>
                <TableHead className="w-[170px]">名称</TableHead>
                <TableHead>仓库地址</TableHead>
                <TableHead className="w-[120px]">默认分支</TableHead>
                <TableHead className="w-[190px]">本地快照</TableHead>
                <TableHead className="w-[180px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((repo) => (
                <ContextMenu key={repo.id}>
                  <ContextMenuTrigger asChild>
                    <TableRow data-state={repo.id === currentRepoId ? 'selected' : undefined}>
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => togglePin(repo)}
                          title={repo.isPinned ? '取消星标' : '设为星标'}
                          className="text-muted-foreground transition-colors hover:text-amber-500"
                        >
                          <Star
                            className={
                              repo.isPinned
                                ? 'h-4 w-4 fill-amber-400 text-amber-400'
                                : 'h-4 w-4'
                            }
                          />
                        </button>
                      </TableCell>
                      <TableCell className="font-medium">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate">{repo.name}</span>
                          {repo.id === currentRepoId && (
                            <Badge variant="default" className="shrink-0">
                              当前
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-[360px] truncate font-mono text-xs text-muted-foreground">
                        {repo.repoUrl}
                      </TableCell>
                      <TableCell className="text-xs">{repo.defaultBranch || '-'}</TableCell>
                      <TableCell className="text-xs">
                        {repo.localPath ? (
                          <button
                            type="button"
                            className="flex max-w-[180px] items-center gap-1 text-left text-muted-foreground hover:text-foreground"
                            title={`${repo.localPath}\n最近下载：${formatTime(repo.lastDownloadAt)}`}
                            onClick={() => void copyTextValue(repo.localPath as string)}
                          >
                            <Copy className="h-3 w-3 shrink-0" />
                            <span className="truncate">{repo.localPath}</span>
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
                            title="诊断连接"
                            onClick={() => void openDiagnose(repo)}
                          >
                            <Activity />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="下载快照"
                            onClick={() => void openDownload(repo)}
                          >
                            <Download />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="编辑"
                            onClick={() => openEdit(repo)}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="删除"
                            className="text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTarget(repo)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => void setCurrentRepo(repo.id)}>
                      设为当前仓库
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => togglePin(repo)}>
                      {repo.isPinned ? '取消星标' : '设为星标'}
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => void openDiagnose(repo)}>
                      诊断连接
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void openDownload(repo)}>
                      下载代码快照
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void copyTextValue(repo.repoUrl)}>
                      复制仓库地址
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => openEdit(repo)}>编辑</ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteTarget(repo)}
                    >
                      删除
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                    没有匹配的仓库
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? '编辑仓库' : '新增仓库'}</DialogTitle>
            <DialogDescription>
              填写完整 HTTP(S) 仓库地址；凭据在顶部切换，全局生效。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>仓库名称</Label>
              <Input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="如：订单服务"
              />
            </div>
            <div className="space-y-1.5">
              <Label>仓库地址</Label>
              <Input
                value={form.repoUrl}
                onChange={(event) => setForm({ ...form, repoUrl: event.target.value })}
                placeholder="https://git.internal/group/app.git"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>默认分支（可选，保存时自动解析）</Label>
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
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? '保存中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={batchOpen} onOpenChange={setBatchOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>批量导入 URL 清单</DialogTitle>
            <DialogDescription>
              一行一个 Git 仓库地址，重复地址会自动跳过。
              {server.baseUrl ? ` 已配置服务器地址，相对路径将自动补全。` : ''}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={batchText}
            onChange={(event) => setBatchText(event.target.value)}
            placeholder={'https://git.internal/group/app.git\n/group/another-repo.git'}
            className="min-h-[180px] font-mono text-xs"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchOpen(false)}>
              取消
            </Button>
            <Button onClick={handleBatchImport}>导入</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={downloadTarget !== null}
        onOpenChange={(open) => {
          if (!open && !downloading) setDownloadTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>下载代码快照</DialogTitle>
            <DialogDescription>
              仓库：{downloadTarget?.name}。将浅克隆到空目录并删除 .git，得到纯代码文件。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>分支 / Tag</Label>
              <Combobox
                value={downloadRef || null}
                onChange={(value) => setDownloadRef(value ?? '')}
                options={refOptions}
                placeholder={loadingRefs ? '读取 Ref 中...' : '选择或输入分支 / Tag'}
                allowCustom
                emptyText="暂无 Ref，可直接输入"
              />
            </div>
            <div className="space-y-1.5">
              <Label>保存目录</Label>
              <div className="flex gap-2">
                <Input
                  value={downloadDir}
                  readOnly
                  placeholder="请选择空目录"
                  className="font-mono text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0"
                  onClick={() => void chooseDirectory()}
                >
                  选择目录
                </Button>
              </div>
            </div>
            {downloading && downloadProgress && (
              <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2 text-xs">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {downloadProgress}
                </span>
                <Button variant="ghost" size="sm" onClick={() => void cancelDownload()}>
                  <X />
                  取消
                </Button>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDownloadTarget(null)}
              disabled={downloading}
            >
              取消
            </Button>
            <Button onClick={() => void handleDownload()} disabled={downloading || loadingRefs}>
              {downloading ? '克隆中...' : '开始下载'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={diagnoseTarget !== null}
        onOpenChange={(open) => !open && setDiagnoseTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>连接诊断</DialogTitle>
            <DialogDescription>
              {diagnoseTarget?.repoUrl} · 使用当前凭据探测 git-upload-pack。
            </DialogDescription>
          </DialogHeader>
          {diagnosing && (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在探测...
            </div>
          )}
          {!diagnosing && diagnoseResult && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <Badge variant={diagnoseResult.ok ? 'success' : 'destructive'}>
                  {diagnoseResult.ok ? '连接成功' : '连接失败'}
                </Badge>
                {diagnoseResult.statusCode !== undefined && (
                  <Badge variant="outline">HTTP {diagnoseResult.statusCode}</Badge>
                )}
                <Badge variant="outline">{diagnoseResult.durationMs} ms</Badge>
              </div>
              <div className="space-y-1">
                <div className="text-muted-foreground">最终请求地址</div>
                <div className="break-all rounded bg-muted px-2 py-1.5 font-mono text-[11px]">
                  {diagnoseResult.finalUrl}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-muted-foreground">提示信息</div>
                <pre className="whitespace-pre-wrap break-words rounded border px-2 py-1.5 text-[11px] leading-relaxed">
                  {diagnoseResult.message}
                </pre>
              </div>
              {diagnoseResult.redirects.length > 0 && (
                <div className="space-y-1">
                  <div className="text-muted-foreground">重定向链路</div>
                  <div className="space-y-1 rounded border p-2">
                    {diagnoseResult.redirects.map((hop, index) => (
                      <div key={`${hop.from}-${index}`} className="break-all font-mono text-[11px]">
                        {index + 1}. {hop.statusCode} {hop.from} → {hop.to}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setDiagnoseTarget(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除仓库"
        description={`确认从本地移除仓库「${deleteTarget?.name ?? ''}」？不会影响远程仓库。`}
        confirmText="删除"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  )
}
