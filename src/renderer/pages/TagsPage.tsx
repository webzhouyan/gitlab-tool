import { useMemo, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Copy,
  GitCommitHorizontal,
  Plus,
  RefreshCw,
  Tag,
  Trash2
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { BranchCombobox } from '@/components/BranchCombobox'
import { BranchCommitsDialog } from '@/components/BranchCommitsDialog'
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
import { Checkbox } from '@/components/ui/checkbox'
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
  useCurrentCredential,
  useCurrentRepo,
  useIsReadonly
} from '@/store/useAppStore'
import type { BatchDeleteResultDto, RefItem } from '@shared/types'
import { copyText, sortRefs, type RefSortDirection } from '@/lib/utils'

export function TagsPage(): React.JSX.Element {
  const repo = useCurrentRepo()
  const credential = useCurrentCredential()
  const readonly = useIsReadonly()
  const server = useAppStore((state) => state.config.server)
  const tags = useAppStore((state) => state.tags)
  const defaultBranch = useAppStore((state) => state.defaultBranch)
  const branches = useAppStore((state) => state.branches)
  const refsLoading = useAppStore((state) => state.refsLoading)
  const refsError = useAppStore((state) => state.refsError)
  const refreshRefs = useAppStore((state) => state.refreshRefs)
  const setPage = useAppStore((state) => state.setPage)

  const [query, setQuery] = useState('')
  const [direction, setDirection] = useState<RefSortDirection>('desc')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState({ tagName: '', ref: '' })
  const [creating, setCreating] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<RefItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchRunning, setBatchRunning] = useState(false)
  const [batchResult, setBatchResult] = useState<BatchDeleteResultDto | null>(null)
  const [commitsTarget, setCommitsTarget] = useState<RefItem | null>(null)

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const matched = keyword ? tags.filter((tag) => tag.name.toLowerCase().includes(keyword)) : tags
    return sortRefs(matched, direction)
  }, [tags, query, direction])

  if (!repo) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="Tag 管理" />
        <EmptyState
          icon={<Tag />}
          title="请先选择仓库"
          description="在顶部「当前仓库」下拉框中选择仓库后，即可查看和管理远程 Tag。"
          actionLabel="前往仓库管理"
          onAction={() => setPage('repos')}
        />
      </div>
    )
  }

  if (!credential) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="Tag 管理" description={repo.repoUrl} />
        <EmptyState
          icon={<Tag />}
          title="请先选择凭据"
          description="在顶部「当前凭据」下拉框中选择包含 Token 的凭据后再操作。"
          actionLabel="前往凭据管理"
          onAction={() => setPage('credentials')}
        />
      </div>
    )
  }

  const allSelected = filtered.length > 0 && filtered.every((tag) => selected.has(tag.name))
  const partiallySelected = filtered.some((tag) => selected.has(tag.name)) && !allSelected

  const toggleAll = (checked: boolean): void => {
    const next = new Set(selected)
    for (const tag of filtered) {
      if (checked) next.add(tag.name)
      else next.delete(tag.name)
    }
    setSelected(next)
  }

  const toggleOne = (name: string, checked: boolean): void => {
    const next = new Set(selected)
    if (checked) next.add(name)
    else next.delete(name)
    setSelected(next)
  }

  const openCreate = (): void => {
    if (readonly) return toast.error('当前为只读凭据，请切换有写权限的凭据')
    setForm({ tagName: '', ref: defaultBranch || branches[0]?.name || 'main' })
    setCreateOpen(true)
  }

  const handleCreate = async (): Promise<void> => {
    const tagName = form.tagName.trim()
    const ref = form.ref.trim()
    if (!tagName) return toast.error('请填写 Tag 名')
    if (!ref) return toast.error('请选择目标 Ref')
    setCreating(true)
    try {
      const result = await window.api.git.createTag(repo, credential, server, tagName, ref)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(`Tag ${tagName} 创建成功`)
      setCreateOpen(false)
      await refreshRefs()
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const result = await window.api.git.deleteTag(repo, credential, server, deleteTarget.name)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(`Tag ${deleteTarget.name} 已删除`)
      setDeleteTarget(null)
      await refreshRefs()
    } finally {
      setDeleting(false)
    }
  }

  const handleBatchDelete = async (): Promise<void> => {
    const names = Array.from(selected)
    if (names.length === 0) return
    setBatchRunning(true)
    try {
      const result = await window.api.git.batchDeleteTags(repo, credential, server, names)
      setBatchOpen(false)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setBatchResult(result.data)
      setSelected(new Set())
      if (result.data.failures.length === 0) {
        toast.success(`已删除 ${result.data.successCount} 个 Tag`)
      } else {
        toast.warning(`成功 ${result.data.successCount} 个，失败 ${result.data.failures.length} 个`)
      }
      await refreshRefs()
    } finally {
      setBatchRunning(false)
    }
  }

  const copyValue = async (value: string, label: string): Promise<void> => {
    if (await copyText(value)) toast.success(`${label}已复制`)
    else toast.error('复制失败')
  }

  const toggleDirection = (): void => {
    setDirection((previous) => (previous === 'desc' ? 'asc' : 'desc'))
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="Tag 管理"
        description={repo.repoUrl}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshRefs()}
              disabled={refsLoading}
            >
              <RefreshCw className={refsLoading ? 'animate-spin' : ''} />
              刷新
            </Button>
            <Button
              size="sm"
              onClick={openCreate}
              disabled={readonly}
              title={readonly ? '当前为只读凭据，请切换有写权限的凭据' : undefined}
            >
              <Plus />
              新建 Tag
            </Button>
          </>
        }
      />

      <div className="mb-3 flex items-center gap-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索 Tag 名"
          className="h-8 max-w-xs"
        />
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          onClick={toggleDirection}
          title={direction === 'desc' ? '当前：名称降序 Z→A' : '当前：名称升序 A→Z'}
        >
          {direction === 'desc' ? <ArrowDownWideNarrow /> : <ArrowUpWideNarrow />}
          {direction === 'desc' ? '名称降序 Z→A' : '名称升序 A→Z'}
        </Button>
      </div>

      {selected.size > 0 && (
        <div className="mb-3 flex items-center justify-between rounded-md border border-primary/20 bg-primary/5 px-3 py-2">
          <span className="text-xs text-primary">已选 {selected.size} 个 Tag</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              取消选择
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={readonly}
              title={readonly ? '当前为只读凭据，请切换有写权限的凭据' : undefined}
              onClick={() => setBatchOpen(true)}
            >
              <Trash2 />
              批量删除
            </Button>
          </div>
        </div>
      )}

      {refsError && (
        <div className="mb-3 whitespace-pre-wrap rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {refsError}
        </div>
      )}

      {refsLoading && tags.length === 0 ? (
        <div className="rounded-lg border py-16 text-center text-sm text-muted-foreground">
          正在读取远程 Tag...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Tag />}
          title={query ? '没有匹配的 Tag' : '暂无 Tag'}
          description={query ? '请调整搜索关键字。' : '当前仓库还没有 Tag，或尚未成功加载。'}
          actionLabel="刷新"
          onAction={() => void refreshRefs()}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[44px]">
                  <Checkbox
                    checked={allSelected ? true : partiallySelected ? 'indeterminate' : false}
                    onCheckedChange={(checked) => toggleAll(checked === true)}
                  />
                </TableHead>
                <TableHead>Tag 名</TableHead>
                <TableHead className="w-[180px]">最新提交 Hash</TableHead>
                <TableHead className="w-[170px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((tag) => (
                <ContextMenu key={tag.name}>
                  <ContextMenuTrigger asChild>
                    <TableRow data-state={selected.has(tag.name) ? 'selected' : undefined}>
                      <TableCell>
                        <Checkbox
                          checked={selected.has(tag.name)}
                          onCheckedChange={(checked) => toggleOne(tag.name, checked === true)}
                        />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{tag.name}</TableCell>
                      <TableCell>
                        <button
                          type="button"
                          className="font-mono text-xs text-primary hover:underline"
                          title={tag.sha}
                          onClick={() => void copyValue(tag.sha, 'Commit Hash ')}
                        >
                          {tag.sha.slice(0, 7)}
                        </button>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-0.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setCommitsTarget(tag)}
                          >
                            <GitCommitHorizontal />
                            查看提交
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="复制 Tag 名"
                            onClick={() => void copyValue(tag.name, 'Tag 名')}
                          >
                            <Copy />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title={readonly ? '当前为只读凭据，请切换有写权限的凭据' : '删除 Tag'}
                            disabled={readonly}
                            className="text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTarget(tag)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => setCommitsTarget(tag)}>
                      查看提交记录
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void copyValue(tag.name, 'Tag 名')}>
                      复制 Tag 名
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void copyValue(tag.sha, 'Commit Hash ')}>
                      复制最新 Hash
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      disabled={readonly}
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteTarget(tag)}
                    >
                      删除 Tag
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建 Tag</DialogTitle>
            <DialogDescription>将在 {repo.name} 上基于指定 Ref 创建并推送 Tag。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Tag 名</Label>
              <Input
                value={form.tagName}
                onChange={(event) => setForm({ ...form, tagName: event.target.value })}
                placeholder="v1.0.0"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>目标 Ref</Label>
              <BranchCombobox
                value={form.ref}
                onChange={(value) => setForm({ ...form, ref: value })}
                placeholder="选择或输入分支"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button onClick={() => void handleCreate()} disabled={creating}>
              {creating ? '创建中...' : '创建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除 Tag"
        description={`确认删除 Tag「${deleteTarget?.name ?? ''}」？该操作不可撤销。`}
        confirmText="删除"
        destructive
        loading={deleting}
        onConfirm={() => void handleDelete()}
      />

      <ConfirmDialog
        open={batchOpen}
        onOpenChange={setBatchOpen}
        title="批量删除 Tag"
        description={`将串行删除已选的 ${selected.size} 个 Tag，此操作不可撤销。`}
        confirmText="批量删除"
        destructive
        loading={batchRunning}
        onConfirm={() => void handleBatchDelete()}
      />

      <Dialog open={batchResult !== null} onOpenChange={(open) => !open && setBatchResult(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>批量删除结果</DialogTitle>
            <DialogDescription>
              成功 {batchResult?.successCount ?? 0} 个，失败 {batchResult?.failures.length ?? 0} 个。
            </DialogDescription>
          </DialogHeader>
          {batchResult && batchResult.failures.length > 0 && (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
              {batchResult.failures.map((failure) => (
                <div key={failure.name} className="text-xs">
                  <span className="font-mono font-medium">{failure.name}</span>
                  <span className="ml-2 text-muted-foreground">{failure.reason}</span>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setBatchResult(null)}>知道了</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {commitsTarget && (
        <BranchCommitsDialog
          open={commitsTarget !== null}
          onOpenChange={(open) => !open && setCommitsTarget(null)}
          repo={repo}
          credential={credential}
          server={server}
          ref={commitsTarget.name}
          sha={commitsTarget.sha}
        />
      )}
    </div>
  )
}
