import { useMemo, useState } from 'react'
import { CheckCircle2, Eye, EyeOff, KeyRound, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import { SimpleSelect } from '@/components/ui/simple-select'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAppStore, useCurrentInstance } from '@/store/useAppStore'
import type { TokenEntry } from '@shared/types'
import { formatTime, maskToken, nowIso, uuid } from '@/lib/utils'

export function TokensPage(): React.JSX.Element {
  const currentInstance = useCurrentInstance()
  const instances = useAppStore((state) => state.config.instances)
  const tokens = useAppStore((state) => state.config.tokens)
  const applyConfig = useAppStore((state) => state.applyConfig)
  const setPage = useAppStore((state) => state.setPage)

  const [query, setQuery] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<TokenEntry | null>(null)
  const [form, setForm] = useState({ name: '', instanceId: '', token: '', remark: '' })
  const [showToken, setShowToken] = useState(false)
  const [saving, setSaving] = useState(false)
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<TokenEntry | null>(null)

  const instanceTokens = useMemo(
    () => tokens.filter((item) => item.instanceId === currentInstance?.id),
    [tokens, currentInstance?.id]
  )

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return instanceTokens
    return instanceTokens.filter(
      (item) =>
        item.name.toLowerCase().includes(keyword) ||
        (item.remark ?? '').toLowerCase().includes(keyword)
    )
  }, [instanceTokens, query])

  if (!currentInstance) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="Token 管理" />
        <EmptyState
          icon={<KeyRound />}
          title="请先选择实例"
          description="Token 隶属于某个 GitLab 实例，请先在顶部选择实例或前往实例管理添加。"
          actionLabel="前往实例管理"
          onAction={() => setPage('instances')}
        />
      </div>
    )
  }

  const openCreate = (): void => {
    setEditing(null)
    setForm({ name: '', instanceId: currentInstance.id, token: '', remark: '' })
    setShowToken(false)
    setDialogOpen(true)
  }

  const openEdit = (token: TokenEntry): void => {
    setEditing(token)
    setForm({
      name: token.name,
      instanceId: token.instanceId,
      token: token.token,
      remark: token.remark ?? ''
    })
    setShowToken(false)
    setDialogOpen(true)
  }

  const handleSave = async (): Promise<void> => {
    const name = form.name.trim()
    const token = form.token.trim()
    const instance = instances.find((item) => item.id === form.instanceId)
    if (!name) return toast.error('请填写显示名称')
    if (!token) return toast.error('请填写 Token')
    if (!instance) return toast.error('请选择所属实例')

    setSaving(true)
    try {
      const result = await window.api.gitlab.verifyToken(instance, token)
      if (!result.ok) {
        toast.error(`Token 验证失败：${result.message}`)
        return
      }
      const next: TokenEntry = {
        id: editing?.id ?? uuid(),
        name,
        token,
        instanceId: instance.id,
        remark: form.remark.trim() || undefined,
        lastValid: true,
        lastValidAt: nowIso()
      }
      applyConfig((config) => ({
        ...config,
        currentTokenId:
          !editing && !config.currentTokenId && instance.id === config.currentInstanceId
            ? next.id
            : config.currentTokenId,
        tokens: editing
          ? config.tokens.map((item) => (item.id === next.id ? next : item))
          : [...config.tokens, next]
      }))
      toast.success(`验证通过：${result.data.name} (@${result.data.username})`)
      setDialogOpen(false)
    } finally {
      setSaving(false)
    }
  }

  const handleVerify = async (token: TokenEntry): Promise<void> => {
    const instance = instances.find((item) => item.id === token.instanceId)
    if (!instance) return toast.error('Token 所属实例不存在')
    setVerifyingId(token.id)
    try {
      const result = await window.api.gitlab.verifyToken(instance, token.token)
      const validAt = nowIso()
      applyConfig((config) => ({
        ...config,
        tokens: config.tokens.map((item) =>
          item.id === token.id
            ? { ...item, lastValid: result.ok, lastValidAt: validAt }
            : item
        )
      }))
      if (result.ok) {
        toast.success(`验证通过：${result.data.name} (@${result.data.username})`)
      } else {
        toast.error(`验证失败：${result.message}`)
      }
    } finally {
      setVerifyingId(null)
    }
  }

  const confirmDelete = (): void => {
    if (!deleteTarget) return
    applyConfig((config) => ({
      ...config,
      tokens: config.tokens.filter((item) => item.id !== deleteTarget.id),
      currentTokenId: config.currentTokenId === deleteTarget.id ? null : config.currentTokenId
    }))
    setDeleteTarget(null)
    toast.success('Token 已删除')
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="Token 管理"
        description={`当前实例：${currentInstance.name}`}
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus />
            新增 Token
          </Button>
        }
      />

      <div className="mb-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按名称或备注搜索"
          className="h-8 max-w-xs"
        />
      </div>

      {instanceTokens.length === 0 ? (
        <EmptyState
          icon={<KeyRound />}
          title="当前实例下还没有 Token"
          description="添加 Personal Access Token，保存前会自动调用 /api/v4/user 验证。"
          actionLabel="新增 Token"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[160px]">名称</TableHead>
                <TableHead className="w-[180px]">Token</TableHead>
                <TableHead>备注</TableHead>
                <TableHead className="w-[110px]">验证状态</TableHead>
                <TableHead className="w-[170px]">最近验证时间</TableHead>
                <TableHead className="w-[130px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((token) => (
                <ContextMenu key={token.id}>
                  <ContextMenuTrigger asChild>
                    <TableRow>
                  <TableCell className="font-medium">{token.name}</TableCell>
                  <TableCell className="font-mono text-xs">{maskToken(token.token)}</TableCell>
                  <TableCell className="max-w-[240px] truncate text-xs text-muted-foreground">
                    {token.remark || '-'}
                  </TableCell>
                  <TableCell>
                    {token.lastValid === true ? (
                      <Badge variant="success">有效</Badge>
                    ) : token.lastValid === false ? (
                      <Badge variant="destructive">无效</Badge>
                    ) : (
                      <Badge variant="outline">未验证</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatTime(token.lastValidAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="验证"
                        disabled={verifyingId === token.id}
                        onClick={() => void handleVerify(token)}
                      >
                        {verifyingId === token.id ? (
                          <RefreshCw className="animate-spin" />
                        ) : (
                          <CheckCircle2 />
                        )}
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(token)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => setDeleteTarget(token)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                    </TableRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem
                      disabled={verifyingId === token.id}
                      onSelect={() => void handleVerify(token)}
                    >
                      验证 Token
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => openEdit(token)}>编辑</ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteTarget(token)}
                    >
                      删除
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                    没有匹配的 Token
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
            <DialogTitle>{editing ? '编辑 Token' : '新增 Token'}</DialogTitle>
            <DialogDescription>保存前会调用 /api/v4/user 校验，失败将阻止保存。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>显示名称</Label>
              <Input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="如：运维账号"
              />
            </div>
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
              <Label>Token 值</Label>
              <div className="relative">
                <Input
                  type={showToken ? 'text' : 'password'}
                  value={form.token}
                  onChange={(event) => setForm({ ...form, token: event.target.value })}
                  placeholder="glpat-xxxxxxxx"
                  className="pr-9 font-mono"
                />
                <button
                  type="button"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowToken((prev) => !prev)}
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>备注（可选）</Label>
              <Input
                value={form.remark}
                onChange={(event) => setForm({ ...form, remark: event.target.value })}
                placeholder="用途说明"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              取消
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? '验证中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除 Token"
        description={`确认删除 Token「${deleteTarget?.name ?? ''}」？`}
        confirmText="删除"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  )
}
