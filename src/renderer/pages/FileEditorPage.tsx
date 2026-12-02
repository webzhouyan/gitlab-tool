import { useEffect, useMemo, useState } from 'react'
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
import { FileCode2, Loader2, Save } from 'lucide-react'
import { toast } from '@/lib/toast'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { BranchCombobox } from '@/components/BranchCombobox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
  const [loaded, setLoaded] = useState<LoadedFile | null>(null)
  const [loading, setLoading] = useState(false)
  const [commitMessage, setCommitMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    setBranch(project?.defaultBranch || '')
    setFilePath('')
    setContent('')
    setLoaded(null)
    setCommitMessage('')
  }, [project?.id])

  useEffect(() => {
    if (project && currentToken && branches.length === 0 && !branchesLoading && !branchError) {
      void refreshBranches()
    }
  }, [project?.id, currentToken?.id, branches.length, branchesLoading, branchError, refreshBranches])

  const extensions = useMemo(() => {
    const list: Extension[] = [editorTheme, EditorView.lineWrapping, keymap.of([indentWithTab])]
    const language = languageFor(loaded?.filePath ?? '')
    if (language) list.push(language)
    return list
  }, [loaded?.filePath])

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

  const handleLoad = async (): Promise<void> => {
    const path = filePath.trim()
    if (!path) return toast.error('请输入文件相对路径')
    if (!branch.trim()) return toast.error('请选择分支')
    setLoading(true)
    try {
      const result = await window.api.gitlab.getFile(
        currentInstance,
        currentToken.token,
        project,
        path,
        branch.trim()
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setContent(result.data.content)
      setLoaded({ filePath: result.data.filePath, branch: result.data.branch })
      setCommitMessage(`更新 ${result.data.filePath}`)
      toast.success('文件已加载')
    } finally {
      setLoading(false)
    }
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
      toast.success('提交成功')
      setConfirmOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <PageHeader
        title="单文件编辑"
        description={`${project.projectPath} · 支持语法高亮与 Ctrl+F 页内搜索替换，仅限 1MB 内文本文件`}
      />

      <div className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border p-3">
        <div className="w-[240px] space-y-1.5">
          <Label>分支</Label>
          <BranchCombobox value={branch} onChange={setBranch} placeholder="选择或输入分支" />
        </div>
        <div className="min-w-[240px] flex-1 space-y-1.5">
          <Label>文件相对路径</Label>
          <Input
            value={filePath}
            onChange={(event) => setFilePath(event.target.value)}
            placeholder="src/config.json"
            className="h-8 font-mono"
            onKeyDown={(event) => {
              if (event.key === 'Enter') void handleLoad()
            }}
          />
        </div>
        <Button size="sm" onClick={() => void handleLoad()} disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <FileCode2 />}
          加载文件
        </Button>
      </div>

      {branchError && (
        <div className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {branchError}
        </div>
      )}

      {!loaded ? (
        <EmptyState
          icon={<FileCode2 />}
          title="尚未加载文件"
          description="输入分支与文件相对路径后点击「加载文件」，超过 1MB 或二进制文件会被拦截。"
        />
      ) : (
        <>
          <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-mono">
              {loaded.filePath} @ {loaded.branch}
            </span>
            <span>{content.length} 字符</span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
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
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border p-3">
            <div className="min-w-[240px] flex-1 space-y-1.5">
              <Label>Commit Message</Label>
              <Input
                value={commitMessage}
                onChange={(event) => setCommitMessage(event.target.value)}
                placeholder="描述本次修改"
                className="h-8"
              />
            </div>
            <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={submitting}>
              <Save />
              提交修改
            </Button>
          </div>
        </>
      )}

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
    </div>
  )
}
