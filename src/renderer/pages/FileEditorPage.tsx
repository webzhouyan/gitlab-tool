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
import { diffLines } from 'diff'
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  X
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
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { cn, uuid } from '@/lib/utils'
import type { RepositoryTreeItem } from '@shared/types'
import {
  useAppStore,
  useCurrentCredential,
  useCurrentRepo,
  useIsReadonly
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

type TreeAction = 'new-file' | 'upload' | 'delete'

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
  readonly: boolean
  onToggle: (path: string) => void
  onSelect: (path: string) => void
  onAction: (action: TreeAction, path: string, type: 'tree' | 'blob') => void
}

function TreeNodeView({
  node,
  depth,
  expanded,
  activePath,
  readonly,
  onToggle,
  onSelect,
  onAction
}: TreeNodeViewProps): React.JSX.Element {
  const isDirectory = node.type === 'tree'
  const isOpen = expanded.has(node.path)

  return (
    <div>
      <ContextMenu>
        <ContextMenuTrigger asChild>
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
        </ContextMenuTrigger>
        <ContextMenuContent>
          {isDirectory ? (
            <>
              <ContextMenuItem
                disabled={readonly}
                onSelect={() => onAction('new-file', node.path, 'tree')}
              >
                <FilePlus2 />
                在此目录新建文件
              </ContextMenuItem>
              <ContextMenuItem
                disabled={readonly}
                onSelect={() => onAction('upload', node.path, 'tree')}
              >
                <Upload />
                上传替换到此目录
              </ContextMenuItem>
            </>
          ) : (
            <>
              <ContextMenuItem
                disabled={readonly}
                onSelect={() => onAction('new-file', node.path, 'blob')}
              >
                <FilePlus2 />
                在同级目录新建文件
              </ContextMenuItem>
              <ContextMenuItem
                disabled={readonly}
                onSelect={() => onAction('upload', node.path, 'blob')}
              >
                <Upload />
                上传替换此文件
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                disabled={readonly}
                className="text-destructive focus:text-destructive"
                onSelect={() => onAction('delete', node.path, 'blob')}
              >
                <Trash2 />
                删除文件
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {isDirectory &&
        isOpen &&
        node.children?.map((child) => (
          <TreeNodeView
            key={child.path}
            node={child}
            depth={depth + 1}
            expanded={expanded}
            activePath={activePath}
            readonly={readonly}
            onToggle={onToggle}
            onSelect={onSelect}
            onAction={onAction}
          />
        ))}
    </div>
  )
}

function DiffPreview({ before, after }: { before: string; after: string }): React.JSX.Element {
  const rows = useMemo(() => {
    const parts = diffLines(before, after)
    const result: Array<{
      oldNo: number | null
      newNo: number | null
      type: 'ctx' | 'add' | 'del'
      text: string
    }> = []
    let oldLine = 1
    let newLine = 1
    for (const part of parts) {
      const lines = part.value.split('\n')
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
      for (const line of lines) {
        if (part.added) {
          result.push({ oldNo: null, newNo: newLine, type: 'add', text: line })
          newLine += 1
        } else if (part.removed) {
          result.push({ oldNo: oldLine, newNo: null, type: 'del', text: line })
          oldLine += 1
        } else {
          result.push({ oldNo: oldLine, newNo: newLine, type: 'ctx', text: line })
          oldLine += 1
          newLine += 1
        }
      }
    }
    return result
  }, [before, after])

  const changed = rows.some((row) => row.type !== 'ctx')

  return (
    <div className="space-y-1">
      {!changed && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
          内容未变化
        </div>
      )}
      <div className="max-h-[300px] overflow-auto rounded-md border bg-muted/20 font-mono text-[11px] leading-relaxed">
        {rows.map((row, index) => (
          <div
            key={`${index}-${row.type}`}
            className={cn(
              'grid grid-cols-[44px_44px_1fr] gap-2 px-2',
              row.type === 'add' && 'bg-emerald-50 text-emerald-800',
              row.type === 'del' && 'bg-red-50 text-red-800'
            )}
          >
            <span className="select-none text-right text-muted-foreground/70">
              {row.oldNo ?? ''}
            </span>
            <span className="select-none text-right text-muted-foreground/70">
              {row.newNo ?? ''}
            </span>
            <span className="whitespace-pre-wrap break-all">
              {row.type === 'add' ? '+ ' : row.type === 'del' ? '- ' : '  '}
              {row.text}
            </span>
          </div>
        ))}
        {rows.length === 0 && (
          <div className="px-3 py-4 text-center text-muted-foreground">没有可预览的内容</div>
        )}
      </div>
    </div>
  )
}

export function FileEditorPage(): React.JSX.Element {
  const repo = useCurrentRepo()
  const credential = useCurrentCredential()
  const readonly = useIsReadonly()
  const server = useAppStore((state) => state.config.server)
  const branches = useAppStore((state) => state.branches)
  const refsLoading = useAppStore((state) => state.refsLoading)
  const refsError = useAppStore((state) => state.refsError)
  const defaultBranch = useAppStore((state) => state.defaultBranch)
  const refreshRefs = useAppStore((state) => state.refreshRefs)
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
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [taskId, setTaskId] = useState<string | null>(null)
  const [progressText, setProgressText] = useState<string | null>(null)
  const taskIdRef = useRef<string | null>(null)
  const treeRequestRef = useRef(0)

  const [discardOpen, setDiscardOpen] = useState(false)
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null)

  const [newFileOpen, setNewFileOpen] = useState(false)
  const [newFileDir, setNewFileDir] = useState('')
  const [newFilePath, setNewFilePath] = useState('')
  const [newFileContent, setNewFileContent] = useState('')
  const [newFileMessage, setNewFileMessage] = useState('')

  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadTarget, setUploadTarget] = useState('')
  const [uploadLocalPath, setUploadLocalPath] = useState('')
  const [uploadMessage, setUploadMessage] = useState('')

  const [deleteFileOpen, setDeleteFileOpen] = useState(false)
  const [deleteFilePath, setDeleteFilePath] = useState('')
  const [deleteFileMessage, setDeleteFileMessage] = useState('')

  const [fileBusy, setFileBusy] = useState(false)

  const dirty = loaded !== null && savedContent !== null && content !== savedContent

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

  useEffect(() => {
    setBranch(repo?.defaultBranch || defaultBranch || '')
    setFilePath('')
    setContent('')
    setSavedContent(null)
    setLoaded(null)
    setCommitMessage('')
    setSearch('')
    setExpanded(new Set())
  }, [repo?.id])

  useEffect(() => {
    if (branch) return
    const fallback = repo?.defaultBranch || defaultBranch || branches[0]?.name
    if (fallback) setBranch(fallback)
  }, [repo?.defaultBranch, defaultBranch, branches, branch])

  useEffect(() => {
    if (repo && credential && branches.length === 0 && !refsLoading && !refsError) {
      void refreshRefs()
    }
  }, [repo?.id, credential?.id, branches.length, refsLoading, refsError, refreshRefs])

  const prepareWorkspace = useCallback(
    async (currentBranch: string, forceRefresh: boolean): Promise<void> => {
      if (!repo || !credential || !currentBranch) {
        setItems([])
        setTruncated(false)
        setTreeError(null)
        setTreeLoading(false)
        return
      }
      const requestId = ++treeRequestRef.current
      const id = uuid()
      setTaskId(id)
      setTreeLoading(true)
      setTreeError(null)
      setProgressText('准备工作区')
      try {
        const result = await window.api.git.prepareEditorWorkspace(
          repo,
          credential,
          server,
          currentBranch,
          forceRefresh,
          id
        )
        if (requestId !== treeRequestRef.current) return
        if (result.ok) {
          setItems(result.data.items)
          setTruncated(result.data.truncated)
        } else {
          setItems([])
          setTruncated(false)
          setTreeError(result.message)
        }
      } finally {
        if (requestId === treeRequestRef.current) {
          setTreeLoading(false)
          setTaskId(null)
          setProgressText(null)
        }
      }
    },
    [repo, credential, server]
  )

  useEffect(() => {
    void prepareWorkspace(branch, false)
  }, [prepareWorkspace, branch])

  const cancelTask = async (): Promise<void> => {
    if (!taskId) return
    await window.api.git.cancelTask(taskId)
    setProgressText('正在取消...')
  }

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
      if (!repo || !ref) return false
      setLoadingFile(true)
      try {
        const result = await window.api.git.readEditorFile(repo, ref, path)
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
    [repo, branch]
  )

  if (!repo) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="单文件编辑" />
        <EmptyState
          icon={<FileCode2 />}
          title="请先选择仓库"
          description="在顶部「当前仓库」下拉框中选择仓库后，即可在线加载并提交单个文本文件。"
          actionLabel="前往仓库管理"
          onAction={() => setPage('repos')}
        />
      </div>
    )
  }

  if (!credential) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHeader title="单文件编辑" description={repo.repoUrl} />
        <EmptyState
          icon={<FileCode2 />}
          title="请先选择凭据"
          description="文件读取与提交需要通过凭据中的 Token 访问原生 Git 服务。"
          actionLabel="前往凭据管理"
          onAction={() => setPage('credentials')}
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
      setBranch(next)
      setSearch('')
      setLoaded(null)
      setContent('')
      setSavedContent(null)
      setCommitMessage('')
    }
    if (dirty) {
      setPendingAction(() => apply)
      setDiscardOpen(true)
      return
    }
    apply()
  }

  const openNewFile = (dir: string | null, basePath?: string): void => {
    if (readonly) return toast.error('当前为只读凭据，请切换有写权限的凭据')
    let directory = ''
    if (dir === null) {
      directory = basePath && basePath.includes('/') ? basePath.slice(0, basePath.lastIndexOf('/')) : ''
    } else {
      directory = dir
    }
    setNewFileDir(directory)
    setNewFilePath(directory ? `${directory}/` : '')
    setNewFileContent('')
    setNewFileMessage('')
    setNewFileOpen(true)
  }

  const openUpload = (target: string, isDirectory: boolean, root = false): void => {
    if (readonly) return toast.error('当前为只读凭据，请切换有写权限的凭据')
    setUploadTarget(root ? '' : isDirectory ? `${target}/` : target)
    setUploadLocalPath('')
    setUploadMessage('')
    setUploadOpen(true)
  }

  const openDelete = (path: string): void => {
    if (readonly) return toast.error('当前为只读凭据，请切换有写权限的凭据')
    setDeleteFilePath(path)
    setDeleteFileMessage(`删除 ${path}`)
    setDeleteFileOpen(true)
  }

  const handleTreeAction = (action: TreeAction, path: string, type: 'tree' | 'blob'): void => {
    if (action === 'new-file') openNewFile(type === 'tree' ? path : null, path)
    else if (action === 'upload') openUpload(path, type === 'tree')
    else openDelete(path)
  }

  const refreshTree = async (): Promise<void> => {
    await prepareWorkspace(branch, false)
  }

  const handleCreateFile = async (): Promise<void> => {
    const targetPath = newFilePath.trim()
    if (!targetPath) return toast.error('请填写文件路径')
    if (!newFileMessage.trim()) return toast.error('请填写 Commit Message')
    setFileBusy(true)
    try {
      const result = await window.api.git.createEditorFile(
        repo,
        credential,
        server,
        branch,
        targetPath,
        newFileContent,
        newFileMessage.trim(),
        uuid()
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(`已新建并提交 ${result.data.filePath}`)
      setNewFileOpen(false)
      await refreshTree()
      await loadFile(result.data.filePath)
    } finally {
      setFileBusy(false)
    }
  }

  const chooseUploadFile = async (): Promise<void> => {
    const picked = await window.api.system.selectFile()
    if (picked) setUploadLocalPath(picked)
  }

  const handleUpload = async (): Promise<void> => {
    const target = uploadTarget.trim()
    if (!target) return toast.error('请填写目标文件路径')
    if (!uploadLocalPath.trim()) return toast.error('请选择本地文件')
    if (!uploadMessage.trim()) return toast.error('请填写 Commit Message')
    setFileBusy(true)
    try {
      const result = await window.api.git.uploadReplaceEditorFile(
        repo,
        credential,
        server,
        branch,
        target,
        uploadLocalPath.trim(),
        uploadMessage.trim(),
        uuid()
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(`已上传并提交 ${result.data.filePath}`)
      setUploadOpen(false)
      await refreshTree()
      await loadFile(result.data.filePath)
    } finally {
      setFileBusy(false)
    }
  }

  const handleDeleteFile = async (): Promise<void> => {
    if (!deleteFileMessage.trim()) return toast.error('请填写 Commit Message')
    setFileBusy(true)
    try {
      const result = await window.api.git.deleteEditorFile(
        repo,
        credential,
        server,
        branch,
        deleteFilePath,
        deleteFileMessage.trim(),
        uuid()
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(`已删除并提交 ${result.data.filePath}`)
      setDeleteFileOpen(false)
      if (loaded?.filePath === deleteFilePath) {
        setLoaded(null)
        setContent('')
        setSavedContent(null)
        setCommitMessage('')
      }
      await refreshTree()
    } finally {
      setFileBusy(false)
    }
  }

  const handleSubmit = async (): Promise<void> => {
    if (!loaded) return
    if (!commitMessage.trim()) return toast.error('请填写 Commit Message')
    setSubmitting(true)
    try {
      const result = await window.api.git.updateEditorFile(
        repo,
        credential,
        server,
        loaded.branch,
        loaded.filePath,
        content,
        commitMessage.trim(),
        uuid()
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setSavedContent(content)
      toast.success('提交成功')
      setConfirmOpen(false)
      await refreshTree()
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
        description={`${repo.repoUrl} · 复用本地工作区、提交前 Diff 预览、右键新建/上传/删除`}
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
                onClick={() => void prepareWorkspace(branch, true)}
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
                    title="刷新文件树（重新克隆）"
                    disabled={treeLoading}
                    onClick={() => void prepareWorkspace(branch, true)}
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

              {treeLoading && progressText && (
                <div className="flex items-center justify-between border-b px-2 py-1.5 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {progressText}
                  </span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-0.5 text-primary"
                    onClick={() => void cancelTask()}
                  >
                    <X className="h-3 w-3" />
                    取消
                  </button>
                </div>
              )}
              {truncated && (
                <div className="border-b bg-amber-50 px-3 py-1.5 text-[11px] text-amber-700">
                  文件较多，仅加载前 5000 条
                </div>
              )}
              {treeError && (
                <div className="border-b px-3 py-2 text-[11px] leading-relaxed text-red-600">
                  {treeError}
                </div>
              )}

              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <div className="min-h-0 flex-1 overflow-y-auto p-1">
                    {treeLoading && items.length === 0 ? (
                      <div className="py-10 text-center text-xs text-muted-foreground">
                        正在准备工作区...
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
                        当前分支暂无文件，可右键新建文件
                      </div>
                    ) : (
                      tree.map((node) => (
                        <TreeNodeView
                          key={node.path}
                          node={node}
                          depth={0}
                          expanded={expanded}
                          activePath={loaded?.filePath ?? null}
                          readonly={readonly}
                          onToggle={toggleDirectory}
                          onSelect={requestOpenFile}
                          onAction={handleTreeAction}
                        />
                      ))
                    )}
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem disabled={readonly} onSelect={() => openNewFile(null)}>
                    <FilePlus2 />
                    在根目录新建文件
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={readonly}
                    onSelect={() => openUpload('', false, true)}
                  >
                    <Upload />
                    上传替换到根目录
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>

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
              disabled={!loaded || !commitMessage.trim() || submitting || loadingFile || readonly}
              title={readonly ? '当前为只读凭据，请切换有写权限的凭据' : undefined}
            >
              <Save />
              保存并提交
            </Button>
          </div>
        </section>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-[820px]">
          <DialogHeader>
            <DialogTitle>提交前 Diff 预览</DialogTitle>
            <DialogDescription>
              {loaded ? `${loaded.filePath} @ ${loaded.branch}` : ''} · {commitMessage}
            </DialogDescription>
          </DialogHeader>
          <DiffPreview before={savedContent ?? ''} after={content} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={submitting}>
              取消
            </Button>
            <Button onClick={() => void handleSubmit()} disabled={submitting}>
              {submitting ? '提交中...' : '确认提交'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newFileOpen} onOpenChange={setNewFileOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建文件</DialogTitle>
            <DialogDescription>
              {newFileDir ? `目录：${newFileDir}` : '根目录'} · 创建后立即提交并推送
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>文件路径</Label>
              <Input
                value={newFilePath}
                onChange={(event) => setNewFilePath(event.target.value)}
                placeholder="src/new-file.ts"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label>初始内容</Label>
              <Textarea
                value={newFileContent}
                onChange={(event) => setNewFileContent(event.target.value)}
                className="min-h-[140px] font-mono text-xs"
                placeholder="文件内容（可为空）"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Commit Message</Label>
              <Input
                value={newFileMessage}
                onChange={(event) => setNewFileMessage(event.target.value)}
                placeholder={`新建 ${newFilePath || '文件'}`}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewFileOpen(false)} disabled={fileBusy}>
              取消
            </Button>
            <Button onClick={() => void handleCreateFile()} disabled={fileBusy}>
              {fileBusy ? '提交中...' : '新建并提交'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>上传替换文件</DialogTitle>
            <DialogDescription>
              将本地文件复制到工作区目标路径并提交推送，支持文本或配置文件。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>目标路径</Label>
              <Input
                value={uploadTarget}
                onChange={(event) => setUploadTarget(event.target.value)}
                placeholder="config/application.yml"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label>本地文件</Label>
              <div className="flex gap-2">
                <Input
                  value={uploadLocalPath}
                  readOnly
                  placeholder="请选择本地文件"
                  className="font-mono text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0"
                  onClick={() => void chooseUploadFile()}
                >
                  选择文件
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Commit Message</Label>
              <Input
                value={uploadMessage}
                onChange={(event) => setUploadMessage(event.target.value)}
                placeholder={`上传替换 ${uploadTarget || '文件'}`}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)} disabled={fileBusy}>
              取消
            </Button>
            <Button onClick={() => void handleUpload()} disabled={fileBusy}>
              {fileBusy ? '提交中...' : '上传并提交'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteFileOpen} onOpenChange={setDeleteFileOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除文件</DialogTitle>
            <DialogDescription>
              将从工作区删除 {deleteFilePath}，并提交推送到 {branch}。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Commit Message</Label>
            <Input
              value={deleteFileMessage}
              onChange={(event) => setDeleteFileMessage(event.target.value)}
              placeholder={`删除 ${deleteFilePath}`}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteFileOpen(false)} disabled={fileBusy}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleDeleteFile()}
              disabled={fileBusy}
            >
              {fileBusy ? '提交中...' : '删除并提交'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
