import { Star } from 'lucide-react'
import appIcon from '@/assets/icon.png'
import { Combobox, type ComboboxOption } from '@/components/ui/combobox'
import { RoleBadge, ROLE_META } from '@/components/RoleBadge'
import { useAppStore } from '@/store/useAppStore'

export function TopContextBar(): React.JSX.Element {
  const config = useAppStore((state) => state.config)
  const setCurrentRepo = useAppStore((state) => state.setCurrentRepo)
  const setCurrentCredential = useAppStore((state) => state.setCurrentCredential)

  const repo = config.repos.find((item) => item.id === config.currentRepoId) ?? null
  const credential =
    config.credentials.find((item) => item.id === config.currentCredentialId) ?? null

  const repoOptions: ComboboxOption[] = [...config.repos]
    .sort((left, right) => {
      if (left.isPinned !== right.isPinned) return left.isPinned ? -1 : 1
      return left.name.localeCompare(right.name, 'zh-CN')
    })
    .map((item) => ({
      value: item.id,
      label: item.name,
      description: item.repoUrl,
      icon: item.isPinned ? (
        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
      ) : undefined
    }))

  const credentialOptions: ComboboxOption[] = config.credentials.map((item) => ({
    value: item.id,
    label: item.name,
    description: `${ROLE_META[item.role].label} · ${item.username}${
      item.remark ? ` · ${item.remark}` : ''
    }`,
    icon: <RoleBadge role={item.role} />
  }))

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b bg-card px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2.5">
          <img
            src={appIcon}
            alt="Git 工具"
            className="h-8 w-8 rounded-md object-cover ring-1 ring-border"
          />
          <div className="whitespace-nowrap text-sm font-semibold">Git Tool</div>
        </div>

        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="hidden whitespace-nowrap sm:inline">当前凭据</span>
          <Combobox
            value={config.currentCredentialId ?? null}
            onChange={(value) => void setCurrentCredential(value)}
            options={credentialOptions}
            placeholder="选择凭据"
            searchPlaceholder="搜索凭据名称或备注..."
            emptyText="暂无凭据，请先前往凭据管理添加"
            className="w-[220px]"
          />
          {credential && <RoleBadge role={credential.role} className="shrink-0" />}
        </div>

        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="hidden whitespace-nowrap sm:inline">当前仓库</span>
          <Combobox
            value={config.currentRepoId ?? null}
            onChange={(value) => void setCurrentRepo(value)}
            options={repoOptions}
            placeholder="选择仓库"
            searchPlaceholder="搜索名称或地址..."
            emptyText="暂无仓库，请先前往仓库管理添加"
            className="w-[300px]"
          />
        </div>
      </div>

      {repo && (
        <div className="hidden min-w-0 shrink-0 text-xs text-muted-foreground lg:block">
          <span className="block max-w-[360px] truncate font-mono">{repo.repoUrl}</span>
        </div>
      )}
    </header>
  )
}
