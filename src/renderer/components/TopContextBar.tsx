import { Star } from 'lucide-react'
import appIcon from '@/assets/icon.png'
import { Combobox, type ComboboxOption } from '@/components/ui/combobox'
import { useAppStore } from '@/store/useAppStore'
import { maskToken } from '@/lib/utils'

export function TopContextBar(): React.JSX.Element {
  const config = useAppStore((state) => state.config)
  const setCurrentInstance = useAppStore((state) => state.setCurrentInstance)
  const setCurrentToken = useAppStore((state) => state.setCurrentToken)
  const setCurrentProject = useAppStore((state) => state.setCurrentProject)

  const instance = config.instances.find((item) => item.id === config.currentInstanceId) ?? null
  const token = config.tokens.find((item) => item.id === config.currentTokenId) ?? null
  const project = config.projects.find((item) => item.id === config.currentProjectId) ?? null

  const instanceOptions: ComboboxOption[] = config.instances.map((item) => ({
    value: item.id,
    label: item.name,
    description: item.baseUrl
  }))

  const tokenOptions: ComboboxOption[] = config.tokens
    .filter((item) => item.instanceId === instance?.id)
    .map((item) => ({
      value: item.id,
      label: `${item.name} (${maskToken(item.token)})`,
      description: item.remark
    }))

  const projectOptions: ComboboxOption[] = config.projects
    .filter((item) => item.instanceId === instance?.id)
    .sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
      return a.name.localeCompare(b.name, 'zh-CN')
    })
    .map((item) => ({
      value: item.id,
      label: item.name,
      description: item.projectPath,
      icon: item.isPinned ? <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" /> : undefined
    }))

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b bg-card px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <img
          src={appIcon}
          alt="GitLab 工具"
          className="h-8 w-8 rounded-md object-cover ring-1 ring-border"
        />
        <div className="mr-2 whitespace-nowrap text-sm font-semibold">GitLab 工具</div>

        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span className="hidden whitespace-nowrap sm:inline">实例</span>
          <Combobox
            value={config.currentInstanceId ?? null}
            onChange={(value) => setCurrentInstance(value)}
            options={instanceOptions}
            placeholder="选择实例"
            searchPlaceholder="搜索实例..."
            emptyText="暂无实例，请先前往实例管理添加"
            className="w-[170px]"
          />
          <span className="text-border">/</span>
          <span className="hidden whitespace-nowrap sm:inline">Token</span>
          <Combobox
            value={config.currentTokenId ?? null}
            onChange={(value) => setCurrentToken(value)}
            options={tokenOptions}
            placeholder="选择 Token"
            searchPlaceholder="搜索 Token..."
            emptyText="该实例下暂无 Token"
            disabled={!instance}
            className="w-[200px]"
          />
          <span className="text-border">/</span>
          <span className="hidden whitespace-nowrap sm:inline">仓库</span>
          <Combobox
            value={config.currentProjectId ?? null}
            onChange={(value) => void setCurrentProject(value)}
            options={projectOptions}
            placeholder="选择仓库"
            searchPlaceholder="搜索名称或路径..."
            emptyText="该实例下暂无仓库"
            disabled={!instance}
            className="w-[220px]"
          />
        </div>
      </div>
      {instance && (
        <div className="hidden shrink-0 items-center gap-2 text-xs text-muted-foreground lg:flex">
          <span className="max-w-[220px] truncate font-mono">{instance.baseUrl}</span>
          {project && (
            <span className="max-w-[220px] truncate rounded bg-muted px-2 py-0.5 font-mono">
              {project.projectPath}
            </span>
          )}
          {token && (
            <span className="rounded bg-muted px-2 py-0.5 font-mono">{maskToken(token.token)}</span>
          )}
        </div>
      )}
    </header>
  )
}
