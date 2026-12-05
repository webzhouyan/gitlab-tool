import { useMemo, useState } from 'react'
import {
  Activity,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Server,
  Trash2,
  X
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { RoleBadge, ROLE_META } from '@/components/RoleBadge'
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
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { SimpleSelect } from '@/components/ui/simple-select'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAppStore, useCurrentCredential, useCurrentRepo } from '@/store/useAppStore'
import type { CredentialRole, DiagnosticResult, GitCredential } from '@shared/types'
import { maskToken, uuid } from '@/lib/utils'

interface CredentialForm {
  name: string
  role: CredentialRole
  username: string
  token: string
  authorName: string
  authorEmail: string
  remark: string
}

const emptyForm: CredentialForm = {
  name: '',
  role: 'dev',
  username: 'oauth2',
  token: '',
  authorName: '',
  authorEmail: '',
  remark: ''
}

export function CredentialsPage(): React.JSX.Element {
  const config = useAppStore((state) => state.config)
  const credentials = config.credentials
  const server = config.server
  const applyConfig = useAppStore((state) => state.applyConfig)
  const repo = useCurrentRepo()
  const currentCredential = useCurrentCredential()

  const [query, setQuery] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<GitCredential | null>(null)
  const [form, setForm] = useState<CredentialForm>(emptyForm)
  const [showToken, setShowToken] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<GitCredential | null>(null)

  const [serverBaseUrl, setServerBaseUrl] = useState(server.baseUrl ?? '')
  const [serverIgnoreSsl, setServerIgnoreSsl] = useState(server.ignoreSslErrors)
  const [serverPatterns, setServerPatterns] = useState(server.protectedBranchPatterns.join(', '))

  const [diagnosingId, setDiagnosingId] = useState<string | null>(null)
  const [diagnoseResult, setDiagnoseResult] = useState<DiagnosticResult | null>(null)
  const [diagnoseName, setDiagnoseName] = useState('')

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return credentials
    return credentials.filter(
      (item) =>
        item.name.toLowerCase().includes(keyword) ||
        item.username.toLowerCase().includes(keyword) ||
        item.authorName.toLowerCase().includes(keyword) ||
        (item.remark ?? '').toLowerCase().includes(keyword)
    )
  }, [credentials, query])

  const openCreate = (): void => {
    setEditing(null)
    setForm(emptyForm)
    setShowToken(false)
    setDialogOpen(true)
  }

  const openEdit = (credential: GitCredential): void => {
    setEditing(credential)
    setForm({
      name: credential.name,
      role: credential.role,
      username: credential.username,
      token: credential.token,
      authorName: credential.authorName,
      authorEmail: credential.authorEmail,
      remark: credential.remark ?? ''
    })
    setShowToken(false)
    setDialogOpen(true)
  }

  const handleSave = (): void => {
    const name = form.name.trim()
    const token = form.token.trim()
    const authorName = form.authorName.trim()
    const authorEmail = form.authorEmail.trim()
    if (!name) return toast.error('请填写凭据名称')
    if (!token) return toast.error('请填写 Token')
    if (!authorName) return toast.error('请填写 Commit Author 名称')
    if (!authorEmail) return toast.error('请填写 Commit Author 邮箱')

    const next: GitCredential = {
      id: editing?.id ?? uuid(),
      name,
      role: form.role,
      username: form.username.trim() || 'oauth2',
      token,
      authorName,
      authorEmail,
      remark: form.remark.trim() || undefined
    }

    applyConfig((configValue) => ({
      ...configValue,
      credentials: editing
        ? configValue.credentials.map((item) => (item.id === next.id ? next : item))
        : [...configValue.credentials, next],
      currentCredentialId: configValue.currentCredentialId ?? next.id
    }))
    toast.success(editing ? '凭据已更新' : '凭据已添加')
    setDialogOpen(false)
  }

  const confirmDelete = (): void => {
    if (!deleteTarget) return
    applyConfig((configValue) => ({
      ...configValue,
      credentials: configValue.credentials.filter((item) => item.id !== deleteTarget.id),
      currentCredentialId:
        configValue.currentCredentialId === deleteTarget.id
          ? null
          : configValue.currentCredentialId
    }))
    setDeleteTarget(null)
    toast.success('凭据已删除')
  }

  const saveServer = (): void => {
    const patterns = serverPatterns
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
    applyConfig((configValue) => ({
      ...configValue,
      server: {
        baseUrl: serverBaseUrl.trim() ? serverBaseUrl.trim().replace(/\/+$/, '') : undefined,
        ignoreSslErrors: serverIgnoreSsl,
        protectedBranchPatterns: patterns.length > 0 ? patterns : ['master', 'main', 'release/*']
      }
    }))
    toast.success('服务器设置已保存')
  }

  const clearCache = async (): Promise<void> => {
    await window.api.cache.clearCommits()
    toast.success('Commit 缓存已清理')
  }

  const handleDiagnose = async (credential: GitCredential): Promise<void> => {
    if (!repo) return toast.error('请先在顶部选择仓库')
    setDiagnosingId(credential.id)
    setDiagnoseName(credential.name)
    setDiagnoseResult(null)
    try {
      const result = await window.api.git.diagnoseConnection(repo.repoUrl, credential, server)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setDiagnoseResult(result.data)
    } finally {
      setDiagnosingId(null)
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="凭据与服务器"
        description="所有仓库共享一套服务器设置，凭据按角色全局切换，不读取本机 Git 配置"
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus />
            新增凭据
          </Button>
        }
      />

      <div className="mb-4 rounded-lg border bg-card/40 p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-medium">
          <Server className="h-4 w-4" />
          全局服务器设置
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="space-y-1.5">
            <Label>服务器地址（可选）</Label>
            <Input
              value={serverBaseUrl}
              onChange={(event) => setServerBaseUrl(event.target.value)}
              placeholder="https://git.internal"
              className="font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              批量导入时用于补全 /group/repo.git 这类相对路径。
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>本地重要分支保护规则</Label>
            <Textarea
              value={serverPatterns}
              onChange={(event) => setServerPatterns(event.target.value)}
              placeholder="master, main, release/*"
              className="min-h-[60px] font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              支持逗号或换行分隔，* 为通配符；命中后删除/合并需要输入分支名确认。
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={serverIgnoreSsl} onCheckedChange={setServerIgnoreSsl} />
            忽略 SSL 证书错误（自签名 / 私有 CA）
          </label>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void clearCache()}>
              清理 Commit 缓存
            </Button>
            <Button size="sm" onClick={saveServer}>
              保存服务器设置
            </Button>
          </div>
        </div>
      </div>

      <div className="mb-3 flex items-center justify-between gap-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按名称、用户名、Author 或备注搜索"
          className="h-8 max-w-sm"
        />
        {currentCredential && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            当前凭据
            <span className="font-medium text-foreground">{currentCredential.name}</span>
            <RoleBadge role={currentCredential.role} />
          </span>
        )}
      </div>

      {credentials.length === 0 ? (
        <EmptyState
          icon={<KeyRound />}
          title="还没有配置凭据"
          description="添加用户名、Token 与 Commit Author 后，即可在顶部切换到该凭据执行操作。"
          actionLabel="新增凭据"
          onAction={openCreate}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[150px]">名称</TableHead>
                <TableHead className="w-[90px]">角色</TableHead>
                <TableHead className="w-[110px]">用户名</TableHead>
                <TableHead className="w-[150px]">Token</TableHead>
                <TableHead className="w-[190px]">Commit Author</TableHead>
                <TableHead>备注</TableHead>
                <TableHead className="w-[130px] text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((credential) => (
                <ContextMenu key={credential.id}>
                  <ContextMenuTrigger asChild>
                    <TableRow
                      data-state={
                        credential.id === config.currentCredentialId ? 'selected' : undefined
                      }
                    >
                      <TableCell className="font-medium">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate">{credential.name}</span>
                          {credential.id === config.currentCredentialId && (
                            <Badge variant="default">当前</Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>
                        <RoleBadge role={credential.role} />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{credential.username}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {maskToken(credential.token)}
                      </TableCell>
                      <TableCell className="truncate text-xs">
                        {credential.authorName}
                        <span className="ml-1 text-muted-foreground">
                          &lt;{credential.authorEmail}&gt;
                        </span>
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground">
                        {credential.remark || '-'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="诊断连接（使用当前仓库）"
                            disabled={diagnosingId === credential.id}
                            onClick={() => void handleDiagnose(credential)}
                          >
                            {diagnosingId === credential.id ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <Activity />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="编辑"
                            onClick={() => openEdit(credential)}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="删除"
                            className="text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTarget(credential)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem
                      disabled={diagnosingId === credential.id}
                      onSelect={() => void handleDiagnose(credential)}
                    >
                      诊断连接
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => openEdit(credential)}>编辑</ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteTarget(credential)}
                    >
                      删除
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? '编辑凭据' : '新增凭据'}</DialogTitle>
            <DialogDescription>
              使用 Basic 鉴权访问原生 Git HTTP 服务，Token 仅保存在本机配置中。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>凭据名称</Label>
                <Input
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  placeholder="如：发版高权限"
                />
              </div>
              <div className="space-y-1.5">
                <Label>角色</Label>
                <SimpleSelect
                  value={form.role}
                  onChange={(value) => setForm({ ...form, role: value as CredentialRole })}
                  options={[
                    { value: 'readonly', label: `${ROLE_META.readonly.label}（禁用写操作）` },
                    { value: 'dev', label: `${ROLE_META.dev.label}（日常开发）` },
                    { value: 'release', label: `${ROLE_META.release.label}（发版/高权限）` }
                  ]}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>用户名</Label>
              <Input
                value={form.username}
                onChange={(event) => setForm({ ...form, username: event.target.value })}
                placeholder="oauth2"
                className="font-mono"
              />
              <p className="text-[11px] text-muted-foreground">
                GitLab 默认使用 oauth2；Gitee 等平台可填写真实账号名。
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Token</Label>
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Commit Author 名称</Label>
                <Input
                  value={form.authorName}
                  onChange={(event) => setForm({ ...form, authorName: event.target.value })}
                  placeholder="张三"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Commit Author 邮箱</Label>
                <Input
                  value={form.authorEmail}
                  onChange={(event) => setForm({ ...form, authorEmail: event.target.value })}
                  placeholder="zhangsan@example.com"
                  className="font-mono"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>权限备注（可选）</Label>
              <Input
                value={form.remark}
                onChange={(event) => setForm({ ...form, remark: event.target.value })}
                placeholder="如：仅只读 / 可推 master"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={handleSave}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="删除凭据"
        description={`确认删除凭据「${deleteTarget?.name ?? ''}」？`}
        confirmText="删除"
        destructive
        onConfirm={confirmDelete}
      />

      <Dialog
        open={diagnoseResult !== null || diagnosingId !== null}
        onOpenChange={(open) => !open && setDiagnoseResult(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>连接诊断 · {diagnoseName}</DialogTitle>
            <DialogDescription>{repo?.repoUrl ?? '未选择仓库'}</DialogDescription>
          </DialogHeader>
          {diagnosingId && (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在探测...
            </div>
          )}
          {diagnoseResult && (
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
              <div className="break-all rounded bg-muted px-2 py-1.5 font-mono text-[11px]">
                {diagnoseResult.finalUrl}
              </div>
              <pre className="whitespace-pre-wrap break-words rounded border px-2 py-1.5 text-[11px] leading-relaxed">
                {diagnoseResult.message}
              </pre>
              {diagnoseResult.redirects.length > 0 && (
                <div className="space-y-1 rounded border p-2">
                  {diagnoseResult.redirects.map((hop, index) => (
                    <div key={`${hop.from}-${index}`} className="break-all font-mono text-[11px]">
                      {index + 1}. {hop.statusCode} {hop.from} → {hop.to}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setDiagnoseResult(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
