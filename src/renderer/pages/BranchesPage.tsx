import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Copy,
  GitBranch,
  GitCommitHorizontal,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { BranchCombobox } from '@/components/BranchCombobox'
import { BranchCommitsDialog } from '@/components/BranchCommitsDialog'
import { ProtectedConfirmDialog } from '@/components/ProtectedConfirmDialog'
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
import type { RefItem } from '@shared/types'
import { copyText, sortRefs, type RefSortDirection } from '@/lib/utils'

export function BranchesPage(): React.JSX.Element {
  const repo = useCurrentRepo()
  const credential = useCurrentCredential()
  const readonly = useIsReadonly()
  const branches = useAppStore((state) => state.branches)
  const server = useAppStore((state) => state.config.server)
  const defaultBranch = useAppStore((state) => state.defaultBranch)
  const refsLoading = useAppStore((state) => state.refsLoading)
  const refsError = useAppStore((state) => state.refsError)
  const refreshRefs = useAppStore((state) => state.refreshRefs)
  const setPage = useAppStore((state) => state.setPage)

  const [query, setQuery] = useState('')
  const [direction, setDirection] = useState<RefSortDirection>('desc')
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState({ branch: '', ref: '' })
  const [creating, setCreating] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<RefItem | null>(null)
  const [protectedTarget, setProtectedTarget] = useState<RefItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [commitsTarget, setCommitsTarget] = useState<RefItem | null>(null)

  useEffect(() => {
    if (repo && credential && branches.length === 0 && !refsLoading && !refsError) {
      void refreshRefs()
    }
  }, [repo?.id, credential?.id, branches.length, refsLoading, refsError, refreshRefs])

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const matched = keyword
      ? branches.filter((branch) => branch.name.toLowerCase().includes(keyword))
      : branches
    return sortRefs(matched, direction, true)
  }, [branches, query, direction])

  if (!repo) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="分支管理" />
        <EmptyState
          icon={<GitBranch />}
          title="请先选择仓库"
          description="在顶部「当前仓库」下拉框中选择仓库后，即可查看和管理远程分支。"
          actionLabel="前往仓库管理"
          onAction={() => setPage('repos')}
        />
      </div>
    )
  }

  if (!credential) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="分支管理" description={repo.repoUrl} />
        <EmptyState
          icon={<GitBranch />}
          title="请先选择凭据"
          description="在顶部「当前凭据」下拉框中选择包含 Token 的凭据后再操作。"
          actionLabel="前往凭据管理"
          onAction={() => setPage('credentials')}
        />
      </div>
    )
  }

  const openCreate = (): void => {
    if (readonly) return toast.error('当前为只读凭据，请切换有写权限的凭据')
    setForm({ branch: '', ref: defaultBranch || branches[0]?.name || 'main' })
    setCreateOpen(true)
  }

  const handleCreate = async (): Promise<void> => {
    const branch = form.branch.trim()
    const ref = form.ref.trim()
    if (!branch) return toast.error('请填写新分支名')
    if (!ref) return toast.error('请选择基于的分支或 Tag')
    setCreating(true)
    try {
      const result = await window.api.git.createBranch(repo, credential, server, branch, ref)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(`分支 ${branch} 创建成功`)
      setCreateOpen(false)
      await refreshRefs()
    } finally {
      setCreating(false)
    }
  }

  const requestDelete = (branch: RefItem): void => {
    if (readonly) {
      toast.error('当前为只读凭据，请切换有写权限的凭据')
      return
    }
    if (branch.isProtectedLocal) {
      setProtectedTarget(branch)
      return
    }
    setDeleteTarget(branch)
  }

  const handleDelete = async (branch: RefItem): Promise<void> => {
    setDeleting(true)
    try {
      const result = await window.api.git.deleteBranch(repo, credential, server, branch.name)
      if (!result.ok) {
        toast.error(
          result.statusCode === 403
            ? `${result.message}（该分支可能是服务端受保护分支，请先在服务端解除保护）`
            : result.message
        )
        return
      }
      toast.success(`分支 ${branch.name} 已删除`)
      setDeleteTarget(null)
      setProtectedTarget(null)
      await refreshRefs()
    } finally {
      setDeleting(false)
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
        title="分支管理"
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
              新建分支
            </Button>
          </>
        }
      />

      <div className="mb-3 flex items-center gap-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索分支名"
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

      {refsError && (
        <div className="mb-3 whitespace-pre-wrap rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {refsError}
        </div>
      )}

      {refsLoading && branches.length === 0 ? (
        <div className="rounded-lg border py-16 text-center text-sm text-muted-foreground">
          正在读取远程分支...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<GitBranch />}
          title={query ? '没有匹配的分支' : '暂无分支'}
          description={query ? '请调整搜索关键字。' : '当前仓库还没有远程分支，或尚未成功加载。'}
          actionLabel="刷新"
          onAction={() => void refreshRefs()}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>分支名</TableHead>
                <TableHead className="w-[180px]">最新提交 Hash</TableHead>
                <TableHead className="w-[170px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((branch) => {
                const defaultBadge = branch.isDefault || branch.name === defaultBranch
                return (
                  <ContextMenu key={branch.name}>
                    <ContextMenuTrigger asChild>
                      <TableRow>
                        <TableCell>
                          <span className="flex items-center gap-1.5">
                            <span className="truncate font-mono text-xs">{branch.name}</span>
                            {defaultBadge && <Badge variant="default">default</Badge>}
                            {branch.isProtectedLocal && (
                              <Badge variant="warning">
                                <ShieldAlert className="h-3 w-3" />
                                本地保护
                              </Badge>
                            )}
                          </span>
                        </TableCell>
                        <TableCell>
                          <button
                            type="button"
                            className="font-mono text-xs text-primary hover:underline"
                            title={branch.sha}
                            onClick={() => void copyValue(branch.sha, 'Commit Hash ')}
                          >
                            {branch.sha.slice(0, 7)}
                          </button>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-0.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => setCommitsTarget(branch)}
                            >
                              <GitCommitHorizontal />
                              查看提交
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="复制分支名"
                              onClick={() => void copyValue(branch.name, '分支名')}
                            >
                              <Copy />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={
                                readonly ? '当前为只读凭据，请切换有写权限的凭据' : '删除分支'
                              }
                              disabled={readonly}
                              className="text-destructive hover:bg-destructive/10"
                              onClick={() => requestDelete(branch)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onSelect={() => setCommitsTarget(branch)}>
                        查看提交记录
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyValue(branch.name, '分支名')}>
                        复制分支名
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => void copyValue(branch.sha, 'Commit Hash ')}>
                        复制最新 Hash
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        disabled={readonly}
                        className="text-destructive focus:text-destructive"
                        onSelect={() => requestDelete(branch)}
                      >
                        删除分支
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建分支</DialogTitle>
            <DialogDescription>将在 {repo.name} 上基于指定 Ref 创建并推送分支。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>新分支名</Label>
              <Input
                value={form.branch}
                onChange={(event) => setForm({ ...form, branch: event.target.value })}
                placeholder="feature/my-branch"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>基于 Ref</Label>
              <BranchCombobox
                value={form.ref}
                onChange={(value) => setForm({ ...form, ref: value })}
                placeholder="选择或输入分支 / Tag"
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
        title="删除分支"
        description={`确认删除分支「${deleteTarget?.name ?? ''}」？该操作不可撤销。`}
        confirmText="删除"
        destructive
        loading={deleting}
        onConfirm={() => deleteTarget && void handleDelete(deleteTarget)}
      />

      <ProtectedConfirmDialog
        open={protectedTarget !== null}
        onOpenChange={(open) => !open && setProtectedTarget(null)}
        title="删除受保护分支"
        description={`即将删除分支「${protectedTarget?.name ?? ''}」，该分支命中本地重要分支保护规则。`}
        branchName={protectedTarget?.name ?? ''}
        confirmText="确认删除"
        loading={deleting}
        onConfirm={() => protectedTarget && void handleDelete(protectedTarget)}
      />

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
