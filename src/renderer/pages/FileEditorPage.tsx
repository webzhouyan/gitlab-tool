import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { json } from '@codemirror/lang-json'
import { yaml } from '@codemirror/lang-yaml'
import { javascript } from '@codemirror/lang-javascript'
import { xml } from '@codemirror/lang-xml'
import { html } from '@codemirror/lang-html'
import { markdown } from '@codemirror/lang-markdown'
import { sql } from '@codemirror/lang-sql'
import { java } from '@codemirror/lang-java'
import { indentWithTab } from '@codemirror/commands'
import type { Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Save,
  Search
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { BranchCombobox } from '@/components/BranchCombobox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { RepositoryTreeItem } from '@shared/types'
import {
  useAppStore,
  useCurrentInstance,
  useCurrentProject,
  useCurrentToken
} from '@/store/useAppStore'

interface LoadedFile {
  filePath: string
  branch: string
}

interface TreeNode {
  name: string
  path: string
  type: 'tree' | 'blob'
  children?: TreeNode[]
}

const editorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'hsl(var(--background))',
      color: 'hsl(var(--foreground))'
    },
    '.cm-scroller': {
      fontFamily: 'Consolas, JetBrains Mono, Menlo, monospace',
      fontSize: '12px',
      lineHeight: '1.6'
    },
    '.cm-content': { caretColor: 'hsl(var(--primary))' },
    '.cm-gutters': {
      backgroundColor: 'hsl(var(--muted) / 0.6)',
      color: 'hsl(var(--muted-foreground))',
      borderRight: '1px solid hsl(var(--border))'
    },
    '.cm-activeLine': { backgroundColor: 'hsl(var(--muted) / 0.45)' },
    '.cm-activeLineGutter': { backgroundColor: 'hsl(var(--muted))' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
      backgroundColor: 'hsl(var(--primary) / 0.15)'
    },
    '.cm-panels': {
      backgroundColor: 'hsl(var(--card))',
      color: 'hsl(var(--foreground))',
      borderTop: '1px solid hsl(var(--border))'
    },
    '.cm-searchMatch': { backgroundColor: 'hsl(45 93% 58% / 0.35)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'hsl(45 93% 58% / 0.65)' }
  },
  { dark: false }
)

function languageFor(filePath: string): Extension | null {
  const extension = filePath.includes('.') ? filePath.split('.').pop()?.toLowerCase() : ''
  switch (extension) {
    case 'json':
      return json()
    case 'yml':
    case 'yaml':
      return yaml()
    case 'js':
    case 'jsx':
      return javascript({ jsx: true })
    case 'ts':
    case 'tsx':
      return javascript({ jsx: true, typescript: true })
    case 'xml':
      return xml()
    case 'html':
    case 'htm':
      return html()
    case 'md':
    case 'markdown':
      return markdown()
    case 'sql':
      return sql()
    case 'java':
      return java()
    default:
      return null
  }
}

function sortTree(nodes: TreeNode[]): void {
  nodes.sort((left, right) => {
    if (left.type !== right.type) return left.type === 'tree' ? -1 : 1
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' })
  })
  for (const node of nodes) {
    if (node.children) sortTree(node.children)
  }
}

function buildTree(items: RepositoryTreeItem[]): TreeNode[] {
  const roots: TreeNode[] = []
  const directories = new Map<string, TreeNode>()

  for (const item of items) {
    const parts = item.path.split('/').filter(Boolean)
    if (parts.length === 0) continue

    let level = roots
    let currentPath = ''
    parts.forEach((part, index) => {
      currentPath = currentPath ? `${currentPath}/${part}` : part
      const isLast = index === parts.length - 1

      if (isLast) {
        if (item.type === 'tree') {
          if (!directories.has(currentPath)) {
            const directory: TreeNode = {
              name: part,
              path: currentPath,
              type: 'tree',
              children: []
            }
            directories.set(currentPath, directory)
            level.push(directory)
          }
        } else if (!level.some((node) => node.path === currentPath)) {
          level.push({ name: part, path: currentPath, type: 'blob' })
        }
        return
      }

      let directory = directories.get(currentPath)
      if (!directory) {
        directory = { name: part, path: currentPath, type: 'tree', children: [] }
        directories.set(currentPath, directory)
        level.push(directory)
      }
      level = directory.children as TreeNode[]
    })
  }

  sortTree(roots)
  return roots
}

interface TreeNodeViewProps {
  node: TreeNode
  depth: number
  expanded: Set<string>
  activePath: string | null
  onToggle: (path: string) => void
  onSelect: (path: string) => void
}

function TreeNodeView({
  node,
  depth,
  expanded,
  activePath,
  onToggle,
  onSelect
}: TreeNodeViewProps): React.JSX.Element {
  const isDirectory = node.type === 'tree'
  const isOpen = expanded.has(node.path)

  return (
    <div>
      <button
        type="button"
        onClick={() => (isDirectory ? onToggle(node.path) : onSelect(node.path))}
        className={cn(
          'flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-accent',
          !isDirectory && activePath === node.path && 'bg-primary/10 text-primary'
        )}
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        title={node.path}
      >
        {isDirectory ? (
          isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          )
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        {isDirectory ? (
          isOpen ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )
        ) : (
          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate">{node.name}</span>
      </button>
      {isDirectory &&
        isOpen &&
        node.children?.map((child) => (
          <TreeNodeView
            key={child.path}
            node={child}
            depth={depth + 1}
            expanded={expanded}
            activePath={activePath}
            onToggle={onToggle}
            onSelect={onSelect}
          />
        ))}
    </div>
  )
}

export function FileEditorPage(): React.JSX.Element {
  const currentInstance = useCurrentInstance()
  const currentToken = useCurrentToken()
  const project = useCurrentProject()
  const branches = useAppStore((state) => state.branches)
  const branchesLoading = useAppStore((state) => state.branchesLoading)
  const branchError = useAppStore((state) => state.branchError)
  const refreshBranches = useAppStore((state) => state.refreshBranches)
  const setPage = useAppStore((state) => state.setPage)

  const [branch, setBranch] = useState('')
  const [filePath, setFilePath] = useState('')
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<LoadedFile | null>(null)
  const [loadingFile, setLoadingFile] = useState(false)
  const [commitMessage, setCommitMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)

  const [search, setSearch] = useState('')
  const [items, setItems] = useState<RepositoryTreeItem[]>([])
  const [truncated, setTruncated] = useState(false)
  const [treeLoading, setTreeLoading] = useState(false)
  const [treeError, setTreeError] = useState<string | null>(null)
  const [treeReloadKey, setTreeReloadKey] = useState(0)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const treeRequestRef = useRef(0)

  const [discardOpen, setDiscardOpen] = useState(false)
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null)

  const dirty = loaded !== null && savedContent !== null && content !== savedContent

  useEffect(() => {
    setBranch(project?.defaultBranch || '')
    setFilePath('')
    setContent('')
    setSavedContent(null)
    setLoaded(null)
    setCommitMessage('')
    setSearch('')
    setExpanded(new Set())
  }, [project?.id])

  useEffect(() => {
    if (project && currentToken && branches.length === 0 && !branchesLoading && !branchError) {
      void refreshBranches()
    }
  }, [project?.id, currentToken?.id, branches.length, branchesLoading, branchError, refreshBranches])

  useEffect(() => {
    if (!currentInstance || !currentToken || !project || !branch) {
      setItems([])
      setTruncated(false)
      setTreeError(null)
      setTreeLoading(false)
      return
    }

    const requestId = ++treeRequestRef.current
    setTreeLoading(true)
    setTreeError(null)
    void (async () => {
      const result = await window.api.gitlab.listTree(currentInstance, currentToken.token, project, branch)
      if (requestId !== treeRequestRef.current) return
      if (result.ok) {
        setItems(result.data.items)
        setTruncated(result.data.truncated)
      } else {
        setItems([])
        setTruncated(false)
        setTreeError(result.message)
      }
      setTreeLoading(false)
    })()
  }, [currentInstance?.id, currentToken?.token, project?.id, branch, treeReloadKey])

  const extensions = useMemo(() => {
    const list: Extension[] = [editorTheme, EditorView.lineWrapping, keymap.of([indentWithTab])]
    const language = languageFor(loaded?.filePath ?? '')
    if (language) list.push(language)
    return list
  }, [loaded?.filePath])

  const tree = useMemo(() => buildTree(items), [items])

  const filteredBlobs = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    if (!keyword) return []
    return items
      .filter(
        (item) =>
          item.type === 'blob' &&
          (item.name.toLowerCase().includes(keyword) || item.path.toLowerCase().includes(keyword))
      )
      .sort((left, right) => left.path.localeCompare(right.path))
  }, [items, search])

  const loadFile = useCallback(
    async (path: string, ref = branch): Promise<boolean> => {
      if (!currentInstance || !currentToken || !project || !ref) return false
      setLoadingFile(true)
      try {
        const result = await window.api.gitlab.getFile(
          currentInstance,
          currentToken.token,
          project,
          path,
          ref
        )
        if (!result.ok) {
          toast.error(result.message)
          return false
        }
        setContent(result.data.content)
        setSavedContent(result.data.content)
        setLoaded({ filePath: result.data.filePath, branch: result.data.branch })
        setFilePath(result.data.filePath)
        setCommitMessage(`更新 ${result.data.filePath}`)
        return true
      } finally {
        setLoadingFile(false)
      }
    },
    [currentInstance, currentToken, project, branch]
  )

  if (!project || !currentInstance) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="单文件编辑" />
        <EmptyState
          icon={<FileCode2 />}
          title="请先选择仓库"
          description="在顶部上下文栏选择实例、Token 与仓库后，即可在线加载并提交单个文本文件。"
          actionLabel="前往仓库管理"
          onAction={() => setPage('projects')}
        />
      </div>
    )
  }

  if (!currentToken) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="单文件编辑" description={project.projectPath} />
        <EmptyState
          icon={<FileCode2 />}
          title="请先选择 Token"
          description="文件读取与提交需要通过 Token 调用 GitLab API。"
          actionLabel="前往 Token 管理"
          onAction={() => setPage('tokens')}
        />
      </div>
    )
  }

  const requestOpenFile = (path: string): void => {
    const target = path.trim()
    if (!target) return toast.error('请输入文件相对路径')
    if (dirty) {
      setPendingAction(() => () => void loadFile(target))
      setDiscardOpen(true)
      return
    }
    void loadFile(target)
  }

  const handleBranchChange = (next: string): void => {
    if (!next || next === branch) return
    const apply = (): void => {
      void (async () => {
        setBranch(next)
        setSearch('')
        if (loaded) {
          const success = await loadFile(loaded.filePath, next)
          if (!success) {
            setLoaded(null)
            setContent('')
            setSavedContent(null)
            setCommitMessage('')
          }
        }
      })()
    }
    if (dirty) {
      setPendingAction(() => apply)
      setDiscardOpen(true)
      return
    }
    apply()
  }

  const handleSubmit = async (): Promise<void> => {
    if (!loaded) return
    if (!commitMessage.trim()) return toast.error('请填写 Commit Message')
    setSubmitting(true)
    try {
      const result = await window.api.gitlab.updateFile(
        currentInstance,
        currentToken.token,
        project,
        loaded.filePath,
        loaded.branch,
        content,
        commitMessage.trim()
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setSavedContent(content)
      toast.success('提交成功')
      setConfirmOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  const toggleDirectory = (path: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <PageHeader
        title="单文件编辑"
        description={`${project.projectPath} · 支持语法高亮、Ctrl+F 搜索替换与未保存保护`}
      />

      <div className="flex min-h-0 flex-1 gap-3">
        <aside
          className={cn(
            'flex shrink-0 flex-col rounded-lg border bg-card/40',
            sidebarOpen ? 'w-[280px]' : 'w-9'
          )}
        >
          {!sidebarOpen ? (
            <div className="flex flex-col items-center gap-1 py-2">
              <Button
                variant="ghost"
                size="icon"
                title="展开文件列表"
                onClick={() => setSidebarOpen(true)}
              >
                <PanelLeftOpen />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="刷新文件树"
                disabled={treeLoading}
                onClick={() => setTreeReloadKey((key) => key + 1)}
              >
                <RefreshCw className={treeLoading ? 'animate-spin' : ''} />
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border-b px-2 py-1.5">
                <span className="pl-1 text-xs font-medium">仓库文件</span>
                <Button
                  variant="ghost"
                  size="icon"
                  title="收起文件列表"
                  onClick={() => setSidebarOpen(false)}
                >
                  <PanelLeftClose />
                </Button>
              </div>

              <div className="space-y-2 border-b p-2">
                <div className="flex items-center gap-1.5">
                  <BranchCombobox
                    value={branch}
                    onChange={handleBranchChange}
                    placeholder="选择或输入分支"
                    className="flex-1"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    title="刷新文件树"
                    disabled={treeLoading}
                    onClick={() => setTreeReloadKey((key) => key + 1)}
                  >
                    <RefreshCw className={treeLoading ? 'animate-spin' : ''} />
                  </Button>
                </div>
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索文件名或路径"
                    className="h-8 pl-7 text-xs"
                  />
                </div>
              </div>

              {truncated && (
                <div className="border-b bg-amber-50 px-3 py-1.5 text-[11px] text-amber-700">
                  文件较多，仅加载前 3000 条
                </div>
              )}
              {treeError && (
                <div className="border-b px-3 py-2 text-[11px] leading-relaxed text-red-600">
                  {treeError}
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto p-1">
                {treeLoading && items.length === 0 ? (
                  <div className="py-10 text-center text-xs text-muted-foreground">
                    正在加载文件列表...
                  </div>
                ) : search.trim() ? (
                  filteredBlobs.length === 0 ? (
                    <div className="py-10 text-center text-xs text-muted-foreground">
                      没有匹配的文件
                    </div>
                  ) : (
                    filteredBlobs.map((item) => (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => requestOpenFile(item.path)}
                        className={cn(
                          'flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-accent',
                          loaded?.filePath === item.path && 'bg-primary/10 text-primary'
                        )}
                        title={item.path}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate font-mono">{item.path}</span>
                      </button>
                    ))
                  )
                ) : tree.length === 0 ? (
                  <div className="py-10 text-center text-xs text-muted-foreground">
                    当前分支暂无文件
                  </div>
                ) : (
                  tree.map((node) => (
                    <TreeNodeView
                      key={node.path}
                      node={node}
                      depth={0}
                      expanded={expanded}
                      activePath={loaded?.filePath ?? null}
                      onToggle={toggleDirectory}
                      onSelect={requestOpenFile}
                    />
                  ))
                )}
              </div>

              <div className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
                {items.length} 个条目
              </div>
            </>
          )}
        </aside>

        <section className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-mono text-xs" title={loaded?.filePath}>
                {loaded ? `${loaded.filePath} @ ${loaded.branch}` : '未打开文件'}
              </span>
              {dirty && <Badge variant="warning">未保存</Badge>}
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                value={filePath}
                onChange={(event) => setFilePath(event.target.value)}
                placeholder="手动输入路径，如 src/config.json"
                className="h-8 w-[250px] font-mono text-xs"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') requestOpenFile(filePath)
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={loadingFile}
                onClick={() => requestOpenFile(filePath)}
              >
                {loadingFile ? <Loader2 className="animate-spin" /> : <FileCode2 />}
                加载
              </Button>
            </div>
            {truncated && (
              <div className="w-full text-[11px] text-amber-600">
                文件树已截断，可手动输入路径加载其他文件
              </div>
            )}
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border">
            {loaded ? (
              <CodeMirror
                key={`${loaded.filePath}@${loaded.branch}`}
                value={content}
                height="100%"
                theme="light"
                extensions={extensions}
                onChange={(next) => setContent(next)}
                basicSetup={{ tabSize: 2 }}
                className="h-full text-xs"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <FileCode2 className="h-7 w-7" />
                <span>从左侧文件列表选择文件，或手动输入路径加载</span>
              </div>
            )}
            {loadingFile && (
              <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-2 rounded-lg border p-2.5">
            <div className="min-w-[240px] flex-1 space-y-1.5">
              <Label>Commit Message</Label>
              <Input
                value={commitMessage}
                onChange={(event) => setCommitMessage(event.target.value)}
                placeholder="描述本次修改"
                className="h-8"
              />
            </div>
            <Button
              size="sm"
              onClick={() => setConfirmOpen(true)}
              disabled={!loaded || !commitMessage.trim() || submitting || loadingFile}
            >
              <Save />
              保存并提交
            </Button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="提交文件修改"
        description={
          loaded
            ? `将提交 ${loaded.filePath} 到分支 ${loaded.branch}，Commit Message：${commitMessage}`
            : ''
        }
        confirmText="确认提交"
        loading={submitting}
        onConfirm={() => void handleSubmit()}
      />

      <ConfirmDialog
        open={discardOpen}
        onOpenChange={(open) => {
          setDiscardOpen(open)
          if (!open) setPendingAction(null)
        }}
        title="放弃未保存的修改？"
        description="当前文件存在未保存的修改，继续操作将丢失这些修改。"
        confirmText="放弃并继续"
        destructive
        onConfirm={() => {
          const action = pendingAction
          setPendingAction(null)
          setDiscardOpen(false)
          action?.()
        }}
      />
    </div>
  )
}
