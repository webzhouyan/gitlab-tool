import { useMemo, useState } from 'react'
import { Download, Pencil, Plus, Server, Trash2, Upload } from 'lucide-react'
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
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAppStore } from '@/store/useAppStore'
import type { GitLabInstance } from '@shared/types'
import { uuid } from '@/lib/utils'

export function InstancesPage(): React.JSX.Element {
  const instances = useAppStore((state) => state.config.instances)
  const tokens = useAppStore((state) => state.config.tokens)
  const projects = useAppStore((state) => state.config.projects)
  const applyConfig = useAppStore((state) => state.applyConfig)
  const reloadConfig = useAppStore((state) => state.reloadConfig)

  const [query, setQuery] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<GitLabInstance | null>(null)
  const [form, setForm] = useState({ name: '', baseUrl: '', ignoreSslErrors: false })
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<GitLabInstance | null>(null)
  const [blockedTarget, setBlockedTarget] = useState<GitLabInstance | null>(null)
  const [deleting, setDeleting] = useState(false)

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return instances
    return instances.filter(
      (item) =>
        item.name.toLowerCase().includes(keyword) || item.baseUrl.toLowerCase().includes(keyword)
    )
  }, [instances, query])

  const tokenCountOf = (id: string): number => tokens.filter((item) => item.instanceId === id).length
  const projectCountOf = (id: string): number =>
    projects.filter((item) => item.instanceId === id).length

  const openCreate = (): void => {
    setEditing(null)
    setForm({ name: '', baseUrl: '', ignoreSslErrors: false })
    setDialogOpen(true)
  }

  const openEdit = (instance: GitLabInstance): void => {
    setEditing(instance)
    setForm({
      name: instance.name,
      baseUrl: instance.baseUrl,
      ignoreSslErrors: instance.ignoreSslErrors
    })
    setDialogOpen(true)
  }

  const handleSave = async (): Promise<void> => {
    const name = form.name.trim()
    const baseUrl = form.baseUrl.trim().replace(/\/+$/, '')
    if (!name) return toast.error('请填写显示名称')
    if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
      return toast.error('BaseUrl 必须以 http:// 或 https:// 开头')
    }

    const candidate: GitLabInstance = {
      id: editing?.id ?? uuid(),
      name,
      baseUrl,
      ignoreSslErrors: form.ignoreSslErrors
    }

    setSaving(true)
    try {
      const result = await window.api.gitlab.testInstance(candidate)
      if (!result.ok) {
        toast.error(`实例不可达：${result.message}`)
        return
      }
      applyConfig((config) => ({
        ...config,
        instances: editing
          ? config.instances.map((item) =>
              item.id === candidate.id ? { ...item, ...candidate } : item
            )
          : [...config.instances, candidate]
      }))
      toast.success(editing ? '实例已更新' : '实例已创建')
      setDialogOpen(false)
    } finally {
      setSaving(false)
    }
  }

  const requestDelete = (instance: GitLabInstance): void => {
    if (tokenCountOf(instance.id) > 0 || projectCountOf(instance.id) > 0) {
      setBlockedTarget(instance)
      return
    }
    setDeleteTarget(instance)
  }

  const confirmDelete = (): void => {
    if (!deleteTarget) return
    setDeleting(true)
    applyConfig((config) => ({
      ...config,
      instances: config.instances.filter((item) => item.id !== deleteTarget.id),
      currentInstanceId: config.currentInstanceId === deleteTarget.id ? null : config.currentInstanceId
    }))
    setDeleting(false)
    setDeleteTarget(null)
    toast.success('实例已删除')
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
    const { addedInstances, addedProjects, skipped } = result.data
    await reloadConfig()
    if (addedInstances === 0 && addedProjects === 0 && skipped === 0) {
      return toast.info('未导入任何配置')
    }
    toast.success(`导入完成：新增实例 ${addedInstances} 个、仓库 ${addedProjects} 个，跳过 ${skipped} 项`)
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="实例管理"
        description="管理 GitLab 服务地址与证书策略，保存前会自动检测可达性"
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
            <Button size="sm" onClick={openCreate}>
              <Plus />
              新增实例
            </Button>
          </>
        }
      />

      <div className="mb-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索名称或 BaseUrl"
          className="h-8 max-w-xs"
        />
      </div>

      {instances.length === 0 ? (
        <EmptyState
          icon={<Server />}
          title="还没有配置 GitLab 实例"
          description="添加内网 GitLab 服务地址后，即可继续配置 Token 与仓库。"
          actionLabel="新增实例"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[180px]">名称</TableHead>
                <TableHead>BaseUrl</TableHead>
                <TableHead className="w-[110px]">忽略 SSL</TableHead>
                <TableHead className="w-[110px]">关联 Token</TableHead>
                <TableHead className="w-[110px]">关联仓库</TableHead>
                <TableHead className="w-[100px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((instance) => (
                <ContextMenu key={instance.id}>
                  <ContextMenuTrigger asChild>
                    <TableRow>
                  <TableCell className="font-medium">{instance.name}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {instance.baseUrl}
                  </TableCell>
                  <TableCell>
                    <Badge variant={instance.ignoreSslErrors ? 'warning' : 'outline'}>
                      {instance.ignoreSslErrors ? '是' : '否'}
                    </Badge>
                  </TableCell>
                  <TableCell>{tokenCountOf(instance.id)}</TableCell>
                  <TableCell>{projectCountOf(instance.id)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(instance)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => requestDelete(instance)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                    </TableRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => openEdit(instance)}>编辑</ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => requestDelete(instance)}
                    >
                      删除
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                    没有匹配的实例
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? '编辑实例' : '新增实例'}</DialogTitle>
            <DialogDescription>保存前会调用 /api/v4/version 检测可达性（200 或 401 均可保存）。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="instance-name">显示名称</Label>
              <Input
                id="instance-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="如：内网生产"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="instance-url">BaseUrl</Label>
              <Input
                id="instance-url"
                value={form.baseUrl}
                onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
                placeholder="https://gitlab.internal"
                className="font-mono"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={form.ignoreSslErrors}
                onCheckedChange={(checked) =>
                  setForm({ ...form, ignoreSslErrors: checked === true })
                }
              />
              忽略 SSL 证书错误（自签名 / 私有 CA）
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              取消
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? '检测中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除实例"
        description={`确认删除实例「${deleteTarget?.name ?? ''}」？此操作不可撤销。`}
        confirmText="删除"
        destructive
        loading={deleting}
        onConfirm={confirmDelete}
      />

      <Dialog open={blockedTarget !== null} onOpenChange={(open) => !open && setBlockedTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>无法删除实例</DialogTitle>
            <DialogDescription>
              实例「{blockedTarget?.name}」仍关联 {blockedTarget ? tokenCountOf(blockedTarget.id) : 0}{' '}
              个 Token、{blockedTarget ? projectCountOf(blockedTarget.id) : 0} 个仓库，请先移除关联数据。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setBlockedTarget(null)}>知道了</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
