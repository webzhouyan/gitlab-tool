import { useEffect, useState } from 'react'
import { ExternalLink, GitMerge, GitPullRequest } from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { BranchCombobox } from '@/components/BranchCombobox'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import {
  useAppStore,
  useCurrentInstance,
  useCurrentProject,
  useCurrentToken
} from '@/store/useAppStore'
import type { MergeRequestDto } from '@shared/types'

const stateLabel: Record<string, string> = {
  opened: '打开中',
  merged: '已合并',
  closed: '已关闭',
  locked: '已锁定'
}

function stateVariant(state: string): 'default' | 'success' | 'destructive' | 'outline' {
  if (state === 'merged') return 'success'
  if (state === 'closed') return 'destructive'
  if (state === 'opened') return 'default'
  return 'outline'
}

export function MergeRequestPage(): React.JSX.Element {
  const currentInstance = useCurrentInstance()
  const currentToken = useCurrentToken()
  const project = useCurrentProject()
  const branches = useAppStore((state) => state.branches)
  const branchesLoading = useAppStore((state) => state.branchesLoading)
  const branchError = useAppStore((state) => state.branchError)
  const refreshBranches = useAppStore((state) => state.refreshBranches)
  const setPage = useAppStore((state) => state.setPage)

  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)
  const [merging, setMerging] = useState(false)
  const [result, setResult] = useState<MergeRequestDto | null>(null)
  const [mergeMessage, setMergeMessage] = useState<string | null>(null)

  useEffect(() => {
    setSource('')
    setTarget(project?.defaultBranch || 'main')
    setTitle('')
    setDescription('')
    setResult(null)
    setMergeMessage(null)
  }, [project?.id])

  useEffect(() => {
    if (project && currentToken && branches.length === 0 && !branchesLoading && !branchError) {
      void refreshBranches()
    }
  }, [project?.id, currentToken?.id, branches.length, branchesLoading, branchError, refreshBranches])

  if (!project || !currentInstance) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="合并请求" />
        <EmptyState
          icon={<GitPullRequest />}
          title="请先选择仓库"
          description="在顶部上下文栏选择实例、Token 与仓库后，即可创建合并请求。"
          actionLabel="前往仓库管理"
          onAction={() => setPage('projects')}
        />
      </div>
    )
  }

  if (!currentToken) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="合并请求" description={project.projectPath} />
        <EmptyState
          icon={<GitPullRequest />}
          title="请先选择 Token"
          description="创建与合并 MR 需要通过 Token 调用 GitLab API。"
          actionLabel="前往 Token 管理"
          onAction={() => setPage('tokens')}
        />
      </div>
    )
  }

  const handleCreate = async (): Promise<void> => {
    if (!source.trim()) return toast.error('请选择源分支')
    if (!target.trim()) return toast.error('请选择目标分支')
    if (source.trim() === target.trim()) return toast.error('源分支与目标分支不能相同')
    if (!title.trim()) return toast.error('请填写 MR 标题')

    setCreating(true)
    try {
      const response = await window.api.gitlab.createMergeRequest(
        currentInstance,
        currentToken.token,
        project,
        {
          source_branch: source.trim(),
          target_branch: target.trim(),
          title: title.trim(),
          description: description.trim()
        }
      )
      if (!response.ok) {
        toast.error(response.message)
        return
      }
      setResult(response.data)
      setMergeMessage(null)
      toast.success(`合并请求 !${response.data.iid} 创建成功`)
    } finally {
      setCreating(false)
    }
  }

  const handleMerge = async (): Promise<void> => {
    if (!result) return
    setMerging(true)
    setMergeMessage(null)
    try {
      const response = await window.api.gitlab.mergeWithAutoClose(
        currentInstance,
        currentToken.token,
        project,
        result.iid
      )
      if (!response.ok) {
        toast.error(response.message)
        return
      }
      const data = response.data
      setResult({ ...result, state: data.state, web_url: data.webUrl })
      setMergeMessage(data.message)
      if (data.merged) {
        toast.success('合并成功')
      } else if (data.autoClosed) {
        toast.warning(data.message)
      } else {
        toast.error(data.message)
      }
    } finally {
      setMerging(false)
    }
  }

  const openInBrowser = (): void => {
    if (result) void window.api.system.openExternal(result.web_url)
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader title="合并请求" description={project.projectPath} />

      <div className="mx-auto w-full max-w-[760px] space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>新建合并请求</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {branchError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {branchError}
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
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>MR 标题</Label>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="简要描述本次变更"
              />
            </div>
            <div className="space-y-1.5">
              <Label>描述（可选）</Label>
              <Textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="补充变更背景、影响范围等"
                className="min-h-[110px]"
              />
            </div>
            <div className="flex justify-end">
              <Button onClick={() => void handleCreate()} disabled={creating}>
                <GitPullRequest />
                {creating ? '创建中...' : '创建合并请求'}
              </Button>
            </div>
          </CardContent>
        </Card>

        {result && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>
                  !{result.iid} {result.title}
                </CardTitle>
                <Badge variant={stateVariant(result.state)}>
                  {stateLabel[result.state] ?? result.state}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded bg-muted px-2 py-0.5 font-mono">{result.source_branch}</span>
                <span>→</span>
                <span className="rounded bg-muted px-2 py-0.5 font-mono">{result.target_branch}</span>
                <button
                  type="button"
                  className="ml-1 inline-flex items-center gap-1 text-primary hover:underline"
                  onClick={openInBrowser}
                >
                  <ExternalLink className="h-3 w-3" />
                  {result.web_url}
                </button>
              </div>
              {mergeMessage && (
                <div className="rounded-md border bg-muted/50 px-3 py-2 text-xs leading-relaxed">
                  {mergeMessage}
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={openInBrowser}>
                  <ExternalLink />
                  在浏览器中打开
                </Button>
                <Button
                  onClick={() => void handleMerge()}
                  disabled={merging || result.state !== 'opened'}
                >
                  <GitMerge />
                  {merging ? '合并中...' : '直接合并（失败自动关闭）'}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
