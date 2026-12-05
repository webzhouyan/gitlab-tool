import { useEffect, useRef, useState } from 'react'
import { GitMerge, Loader2, X } from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { BranchCombobox } from '@/components/BranchCombobox'
import { ProtectedConfirmDialog } from '@/components/ProtectedConfirmDialog'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  useAppStore,
  useCurrentCredential,
  useCurrentRepo,
  useIsReadonly
} from '@/store/useAppStore'
import { uuid } from '@/lib/utils'

export function MergeBranchPage(): React.JSX.Element {
  const repo = useCurrentRepo()
  const credential = useCurrentCredential()
  const readonly = useIsReadonly()
  const server = useAppStore((state) => state.config.server)
  const defaultBranch = useAppStore((state) => state.defaultBranch)
  const branches = useAppStore((state) => state.branches)
  const refsError = useAppStore((state) => state.refsError)
  const refreshRefs = useAppStore((state) => state.refreshRefs)
  const setPage = useAppStore((state) => state.setPage)

  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [protectedOpen, setProtectedOpen] = useState(false)
  const [merging, setMerging] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [progressText, setProgressText] = useState<string | null>(null)
  const taskIdRef = useRef<string | null>(null)

  useEffect(() => {
    taskIdRef.current = taskId
  }, [taskId])

  useEffect(() => {
    setSource('')
    setTarget(defaultBranch || branches[0]?.name || '')
    setMessage(null)
  }, [repo?.id, defaultBranch])

  useEffect(() => {
    return window.api.git.onProgress((event) => {
      if (event.taskId === taskIdRef.current) {
        setProgressText(
          `${event.phase} ${event.loaded}${event.total ? `/${event.total}` : ''}`.trim()
        )
      }
    })
  }, [])

  if (!repo) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="分支合并" />
        <EmptyState
          icon={<GitMerge />}
          title="请先选择仓库"
          description="在顶部「当前仓库」下拉框中选择仓库后，即可执行原生 Git 合并。"
          actionLabel="前往仓库管理"
          onAction={() => setPage('repos')}
        />
      </div>
    )
  }

  if (!credential) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="分支合并" description={repo.repoUrl} />
        <EmptyState
          icon={<GitMerge />}
          title="请先选择凭据"
          description="在顶部「当前凭据」下拉框中选择包含写权限的凭据后再操作。"
          actionLabel="前往凭据管理"
          onAction={() => setPage('credentials')}
        />
      </div>
    )
  }

  const targetRef = branches.find((item) => item.name === target.trim())
  const targetProtected = Boolean(targetRef?.isProtectedLocal)

  const handleMerge = async (): Promise<void> => {
    if (!source.trim()) return toast.error('请选择源分支')
    if (!target.trim()) return toast.error('请选择目标分支')
    if (source.trim() === target.trim()) return toast.error('源分支与目标分支不能相同')
    if (readonly) return toast.error('当前为只读凭据，请切换有写权限的凭据')

    const id = uuid()
    setTaskId(id)
    setMerging(true)
    setMessage(null)
    setProgressText('准备中')
    try {
      const result = await window.api.git.mergeBranch(
        repo,
        credential,
        server,
        source.trim(),
        target.trim(),
        id
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setMessage(result.data.message)
      toast.success('合并完成')
      setConfirmOpen(false)
      setProtectedOpen(false)
      await refreshRefs()
    } finally {
      setMerging(false)
      setTaskId(null)
      setProgressText(null)
    }
  }

  const cancel = async (): Promise<void> => {
    if (!taskId) return
    await window.api.git.cancelTask(taskId)
    setProgressText('正在取消...')
  }

  const requestMerge = (): void => {
    if (readonly) return toast.error('当前为只读凭据，请切换有写权限的凭据')
    if (!source.trim() || !target.trim()) return toast.error('请先选择源分支与目标分支')
    if (source.trim() === target.trim()) return toast.error('源分支与目标分支不能相同')
    if (targetProtected) setProtectedOpen(true)
    else setConfirmOpen(true)
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader title="分支合并" description={repo.repoUrl} />

      <div className="mx-auto w-full max-w-[720px] space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>原生 Git 合并</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs leading-relaxed text-muted-foreground">
              将在临时目录拉取仓库历史，把源分支合并到目标分支后推送。若发生冲突或目标分支受保护，操作会中止并给出提示。
            </p>
            {refsError && (
              <div className="whitespace-pre-wrap rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {refsError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>源分支</Label>
                <BranchCombobox
                  value={source}
                  onChange={setSource}
                  placeholder="选择或输入源分支"
                />
              </div>
              <div className="space-y-1.5">
                <Label>目标分支</Label>
                <BranchCombobox
                  value={target}
                  onChange={setTarget}
                  placeholder="选择或输入目标分支"
                />
                {targetProtected && (
                  <p className="text-[11px] text-amber-600">
                    该分支命中本地重要分支保护规则，合并前需要输入分支名二次确认。
                  </p>
                )}
              </div>
            </div>
            {message && (
              <div className="whitespace-pre-wrap rounded-md border bg-muted/50 px-3 py-2 text-xs leading-relaxed">
                {message}
              </div>
            )}
            {merging && progressText && (
              <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2 text-xs">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {progressText}
                </span>
                <Button variant="ghost" size="sm" onClick={() => void cancel()}>
                  <X />
                  取消
                </Button>
              </div>
            )}
            <div className="flex justify-end">
              <Button
                onClick={requestMerge}
                disabled={merging || !source || !target || readonly}
                title={readonly ? '当前为只读凭据，请切换有写权限的凭据' : undefined}
              >
                <GitMerge />
                合并分支
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="合并分支"
        description={`将把 ${source.trim()} 合并到 ${target.trim()} 并推送到远程仓库，确认继续？`}
        confirmText="确认合并"
        loading={merging}
        onConfirm={() => void handleMerge()}
      />

      <ProtectedConfirmDialog
        open={protectedOpen}
        onOpenChange={setProtectedOpen}
        title="合并到受保护分支"
        description={`目标分支「${target.trim()}」命中本地重要分支保护规则，请确认后继续。`}
        branchName={target.trim()}
        confirmText="确认合并"
        loading={merging}
        onConfirm={() => void handleMerge()}
      />
    </div>
  )
}
