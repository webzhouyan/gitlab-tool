import {
  FileCode2,
  FolderGit2,
  GitBranch,
  GitMerge,
  KeyRound,
  ScrollText,
  Server,
  Tag
} from 'lucide-react'
import type { PageKey } from '@shared/types'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'

interface NavItem {
  key: PageKey
  label: string
  icon: React.ReactNode
}

interface NavGroup {
  label: string
  items: NavItem[]
}

const groups: NavGroup[] = [
  {
    label: '工作区',
    items: [
      { key: 'branches', label: '分支管理', icon: <GitBranch /> },
      { key: 'tags', label: 'Tag 管理', icon: <Tag /> },
      { key: 'merge-requests', label: '合并请求', icon: <GitMerge /> },
      { key: 'file-editor', label: '单文件编辑', icon: <FileCode2 /> }
    ]
  },
  {
    label: '资源配置',
    items: [
      { key: 'projects', label: '仓库管理', icon: <FolderGit2 /> },
      { key: 'tokens', label: 'Token 管理', icon: <KeyRound /> },
      { key: 'instances', label: '实例管理', icon: <Server /> }
    ]
  },
  {
    label: '记录',
    items: [{ key: 'logs', label: '操作日志', icon: <ScrollText /> }]
  }
]

export function SidebarNav(): React.JSX.Element {
  const page = useAppStore((state) => state.page)
  const setPage = useAppStore((state) => state.setPage)

  return (
    <aside className="flex w-52 shrink-0 flex-col gap-5 overflow-y-auto border-r bg-card/50 px-3 py-4">
      {groups.map((group) => (
        <div key={group.label} className="space-y-1">
          <div className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {group.label}
          </div>
          {group.items.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setPage(item.key)}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0',
                page === item.key
                  ? 'bg-primary/10 font-medium text-primary'
                  : 'text-foreground/80 hover:bg-accent hover:text-foreground'
              )}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      ))}
    </aside>
  )
}
