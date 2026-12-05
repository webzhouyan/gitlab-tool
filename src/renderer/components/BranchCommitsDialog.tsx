import { useEffect, useRef, useState } from 'react'
import { Copy, GitCommitHorizontal, Loader2, RefreshCw, X } from 'lucide-react'
import { toast } from '@/lib/toast'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type {
  CommitMeta,
  GitCredential,
  GitRepo,
  ServerConfig
} from '@shared/types'
import { copyText, formatTime, uuid } from '@/lib/utils'

interface BranchCommitsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  repo: GitRepo
  credential: GitCredential
  server: ServerConfig
  ref: string
  sha: string
}

export function BranchCommitsDialog({
  open,
  onOpenChange,
  repo,
  credential,
  server,
  ref,
  sha
}: BranchCommitsDialogProps): React.JSX.Element {
  const [commits, setCommits] = useState<CommitMeta[]>([])
  const [depth, setDepth] = useState(10)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [progressText, setProgressText] = useState<string | null>(null)
  const taskIdRef = useRef<string | null>(null)

  useEffect(() => {
    taskIdRef.current = taskId
  }, [taskId])

  useEffect(() => {
    return window.api.git.onProgress((event) => {
      if (event.taskId === taskIdRef.current) {
        const total = event.total ? `/${event.total}` : ''
        setProgressText(`${event.phase} ${event.loaded}${total}`.trim())
      }
    })
  }, [])

  const load = async (nextDepth: number): Promise<void> => {
    if (!ref) return
    const id = uuid()
    setTaskId(id)
    setLoading(true)
    setError(null)
    setProgressText('准备拉取提交记录')
    try {
      const result = await window.api.git.listBranchCommits(
        repo,
        credential,
        server,
        ref,
        sha,
        nextDepth,
        id
      )
      if (!result.ok) {
        setError(result.message)
        return
      }
      setCommits(result.data)
      setDepth(nextDepth)
    } finally {
      setLoading(false)
      setTaskId(null)
      setProgressText(null)
    }
  }

  useEffect(() => {
    if (!open) {
      setCommits([])
      setDepth(10)
      setError(null)
      return
    }
    void load(10)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, repo.id, ref, sha])

  const cancel = async (): Promise<void> => {
    if (!taskId) return
    await window.api.git.cancelTask(taskId)
    setProgressText('正在取消...')
  }

  const copySha = async (value: string): Promise<void> => {
    if (await copyText(value)) toast.success('Commit SHA 已复制')
    else toast.error('复制失败')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[760px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitCommitHorizontal className="h-4 w-4" />
            提交记录 · {ref}
          </DialogTitle>
          <DialogDescription>
            最近 {depth} 条提交，按从新到旧排列；点击 SHA 可复制完整值。
          </DialogDescription>
        </DialogHeader>

        {loading && progressText && (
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

        {error && (
          <div className="whitespace-pre-wrap rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
          {loading && commits.length === 0 && (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在拉取提交记录...
            </div>
          )}
          {!loading && commits.length === 0 && !error && (
            <div className="py-12 text-center text-xs text-muted-foreground">暂无提交记录</div>
          )}
          {commits.map((commit) => (
            <div key={commit.sha} className="rounded-md border bg-card p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent"
                  title="复制完整 SHA"
                  onClick={() => void copySha(commit.sha)}
                >
                  {commit.sha.slice(0, 7)}
                  <Copy className="h-3 w-3" />
                </button>
                <span className="font-medium text-foreground">{commit.author}</span>
                {commit.email && <span className="truncate">{commit.email}</span>}
                <span className="ml-auto">{formatTime(commit.timestamp)}</span>
              </div>
              <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-xs leading-relaxed">
                {commit.message}
              </pre>
            </div>
          ))}
        </div>

        <DialogFooter className="justify-between sm:justify-between">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={loading} onClick={() => void load(depth)}>
              <RefreshCw className={loading ? 'animate-spin' : ''} />
              刷新
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={loading || depth >= 100}
              onClick={() => void load(Math.min(depth + 10, 100))}
            >
              加载更多（+10）
            </Button>
          </div>
          <div className="flex items-center gap-2">
            {depth >= 100 && <Badge variant="outline">已到 100 条上限</Badge>}
            <Button size="sm" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
