import { useEffect, useMemo, useState } from 'react'
import { Copy, GitBranch, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { BranchCombobox } from '@/components/BranchCombobox'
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
  useCurrentInstance,
  useCurrentProject,
  useCurrentToken
} from '@/store/useAppStore'
import type { BranchDto } from '@shared/types'
import { copyText, formatTime, shortHash } from '@/lib/utils'

export function BranchesPage(): React.JSX.Element {
  const currentInstance = useCurrentInstance()
  const currentToken = useCurrentToken()
  const project = useCurrentProject()
  const branches = useAppStore((state) => state.branches)
  const branchesLoading = useAppStore((state) => state.branchesLoading)
  const branchError = useAppStore((state) => state.branchError)
  const refreshBranches = useAppStore((state) => state.refreshBranches)
  const setPage = useAppStore((state) => state.setPage)

  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState({ branch: '', ref: '' })
  const [creating, setCreating] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<BranchDto | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (project && currentToken && branches.length === 0 && !branchesLoading && !branchError) {
      void refreshBranches()
    }
  }, [project?.id, currentToken?.id, branches.length, branchesLoading, branchError, refreshBranches])

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return branches
    return branches.filter((branch) => branch.name.toLowerCase().includes(keyword))
  }, [branches, query])

  if (!project || !currentInstance) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="分支管理" />
        <EmptyState
          icon={<GitBranch />}
          title="请先选择仓库"
          description="在顶部上下文栏选择实例、Token 与仓库后，即可查看和管理远程分支。"
          actionLabel="前往仓库管理"
          onAction={() => setPage('projects')}
        />
      </div>
    )
  }

  if (!currentToken) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="分支管理" description={project.projectPath} />
        <EmptyState
          icon={<GitBranch />}
          title="请先选择 Token"
          description="分支操作需要通过 Token 调用 GitLab API。"
          actionLabel="前往 Token 管理"
          onAction={() => setPage('tokens')}
        />
      </div>
    )
  }

  const openCreate = (): void => {
    setForm({ branch: '', ref: project.defaultBranch || 'main' })
    setCreateOpen(true)
  }

  const handleCreate = async (): Promise<void> => {
    const branch = form.branch.trim()
    const ref = form.ref.trim()
    if (!branch) return toast.error('请填写新分支名')
    if (!ref) return toast.error('请选择基于的分支或提交')
    setCreating(true)
    try {
      const result = await window.api.gitlab.createBranch(
        currentInstance,
        currentToken.token,
        project,
        branch,
        ref
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(`分支 ${branch} 创建成功`)
      setCreateOpen(false)
      await refreshBranches()
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const result = await window.api.gitlab.deleteBranch(
        currentInstance,
        currentToken.token,
        project,
        deleteTarget.name
      )
      if (!result.ok) {
        toast.error(
          result.statusCode === 403
            ? `${result.message}（该分支可能为受保护分支，请先在 GitLab 中解除保护）`
            : result.message
        )
        return
      }
      toast.success(`分支 ${deleteTarget.name} 已删除`)
      setDeleteTarget(null)
      await refreshBranches()
    } finally {
      setDeleting(false)
    }
  }

  const copyName = async (name: string): Promise<void> => {
    if (await copyText(name)) toast.success('分支名已复制')
    else toast.error('复制失败')
  }

  const defaultBranch = project.defaultBranch

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="分支管理"
        description={project.projectPath}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void refreshBranches()} disabled={branchesLoading}>
              <RefreshCw className={branchesLoading ? 'animate-spin' : ''} />
              刷新
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus />
              新建分支
            </Button>
          </>
        }
      />

      <div className="mb-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索分支名"
          className="h-8 max-w-xs"
        />
      </div>

      {branchError && (
        <div className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {branchError}
        </div>
      )}

      {branchesLoading && branches.length === 0 ? (
        <div className="rounded-lg border py-16 text-center text-sm text-muted-foreground">
          正在加载分支...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<GitBranch />}
          title={query ? '没有匹配的分支' : '暂无分支'}
          description={query ? '请调整搜索关键字。' : '当前仓库还没有远程分支，或尚未成功加载。'}
          actionLabel="刷新"
          onAction={() => void refreshBranches()}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>分支名</TableHead>
                <TableHead className="w-[110px]">最近提交</TableHead>
                <TableHead className="w-[150px]">提交作者</TableHead>
                <TableHead className="w-[170px]">提交时间</TableHead>
                <TableHead className="w-[100px]">受保护</TableHead>
                <TableHead className="w-[100px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((branch) => (
                <ContextMenu key={branch.name}>
                  <ContextMenuTrigger asChild>
                    <TableRow>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <span className="truncate font-mono text-xs">{branch.name}</span>
                      {(branch.default || branch.name === defaultBranch) && (
                        <Badge variant="default">default</Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {shortHash(branch.commit?.short_id ?? branch.commit?.id)}
                  </TableCell>
                  <TableCell className="truncate text-xs">
                    {branch.commit?.author_name || '-'}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatTime(branch.commit?.committed_date ?? branch.commit?.authored_date)}
                  </TableCell>
                  <TableCell>
                    {branch.protected ? (
                      <Badge variant="warning">是</Badge>
                    ) : (
                      <Badge variant="outline">否</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="复制分支名"
                        onClick={() => void copyName(branch.name)}
                      >
                        <Copy />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="删除分支"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => setDeleteTarget(branch)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                    </TableRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => void copyName(branch.name)}>
                      复制分支名
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteTarget(branch)}
                    >
                      删除分支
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
            <DialogTitle>新建分支</DialogTitle>
            <DialogDescription>
              将在 {project.projectPath} 上基于指定 Ref 创建分支。
            </DialogDescription>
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
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
