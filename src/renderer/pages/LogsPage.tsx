import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, ScrollText, Trash2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { OperationLogEntry } from '@shared/types'
import { formatTime } from '@/lib/utils'

export function LogsPage(): React.JSX.Element {
  const [logs, setLogs] = useState<OperationLogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)

  const loadLogs = async (): Promise<void> => {
    setLoading(true)
    try {
      setLogs(await window.api.logs.list())
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadLogs()
  }, [])

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return logs
    return logs.filter((log) =>
      [log.action, log.projectPath ?? '', log.target, log.message, log.instanceName]
        .join(' ')
        .toLowerCase()
        .includes(keyword)
    )
  }, [logs, query])

  const handleClear = async (): Promise<void> => {
    setClearing(true)
    try {
      await window.api.logs.clear()
      setLogs([])
      setClearOpen(false)
      toast.success('操作日志已清空')
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="操作日志"
        description="自动记录下载快照、分支 / Tag、MR 与单文件提交等写操作，最多保留 500 条"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void loadLogs()} disabled={loading}>
              <RefreshCw className={loading ? 'animate-spin' : ''} />
              刷新
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setClearOpen(true)}
              disabled={logs.length === 0}
            >
              <Trash2 />
              清空日志
            </Button>
          </>
        }
      />

      <div className="mb-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按操作类型、仓库、目标或摘要搜索"
          className="h-8 max-w-sm"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<ScrollText />}
          title={query ? '没有匹配的日志' : '暂无操作日志'}
          description={
            query ? '请调整搜索关键字。' : '执行下载快照、分支 / Tag 变更、MR 或单文件提交后，日志会自动出现在这里。'
          }
          actionLabel="刷新"
          onAction={() => void loadLogs()}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[160px]">时间</TableHead>
                <TableHead className="w-[110px]">实例</TableHead>
                <TableHead className="w-[170px]">仓库</TableHead>
                <TableHead className="w-[110px]">操作类型</TableHead>
                <TableHead className="w-[160px]">目标对象</TableHead>
                <TableHead className="w-[80px]">状态</TableHead>
                <TableHead className="w-[80px]">耗时</TableHead>
                <TableHead>摘要</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatTime(log.timestamp)}
                  </TableCell>
                  <TableCell className="truncate text-xs">{log.instanceName}</TableCell>
                  <TableCell className="truncate font-mono text-xs text-muted-foreground">
                    {log.projectPath || '-'}
                  </TableCell>
                  <TableCell className="text-xs">{log.action}</TableCell>
                  <TableCell className="max-w-[160px] truncate text-xs">{log.target}</TableCell>
                  <TableCell>
                    {log.success ? (
                      <Badge variant="success">成功</Badge>
                    ) : (
                      <Badge variant="destructive">失败</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{log.durationMs} ms</TableCell>
                  <TableCell className="max-w-[320px] truncate text-xs text-muted-foreground">
                    {log.message}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="清空操作日志"
        description="将删除全部本地操作日志，此操作不可撤销。"
        confirmText="清空"
        destructive
        loading={clearing}
        onConfirm={() => void handleClear()}
      />
    </div>
  )
}
