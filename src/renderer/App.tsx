import { lazy, Suspense, useEffect } from 'react'
import { Toaster } from 'sonner'
import { SidebarNav } from '@/components/SidebarNav'
import { TopContextBar } from '@/components/TopContextBar'
import { useAppStore } from '@/store/useAppStore'

const BranchesPage = lazy(() =>
  import('@/pages/BranchesPage').then((module) => ({ default: module.BranchesPage }))
)
const TagsPage = lazy(() =>
  import('@/pages/TagsPage').then((module) => ({ default: module.TagsPage }))
)
const MergePage = lazy(() =>
  import('@/pages/MergeBranchPage').then((module) => ({ default: module.MergeBranchPage }))
)
const FileEditorPage = lazy(() =>
  import('@/pages/FileEditorPage').then((module) => ({ default: module.FileEditorPage }))
)
const ReposPage = lazy(() =>
  import('@/pages/ProjectsPage').then((module) => ({ default: module.ProjectsPage }))
)
const CredentialsPage = lazy(() =>
  import('@/pages/CredentialsPage').then((module) => ({ default: module.CredentialsPage }))
)
const LogsPage = lazy(() =>
  import('@/pages/LogsPage').then((module) => ({ default: module.LogsPage }))
)

const pages = {
  branches: BranchesPage,
  tags: TagsPage,
  merge: MergePage,
  'file-editor': FileEditorPage,
  repos: ReposPage,
  credentials: CredentialsPage,
  logs: LogsPage
}

export default function App(): React.JSX.Element {
  const page = useAppStore((state) => state.page)
  const init = useAppStore((state) => state.init)
  const Page = pages[page]

  useEffect(() => {
    void init()
  }, [init])

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <TopContextBar />
      <div className="flex flex-1 overflow-hidden">
        <SidebarNav />
        <main className="flex-1 overflow-hidden">
          <div className="mx-auto flex h-full w-full max-w-[1440px] flex-col overflow-y-auto px-6 py-5">
            <Suspense
              fallback={
                <div className="flex flex-1 items-center justify-center py-16 text-sm text-muted-foreground">
                  正在加载页面...
                </div>
              }
            >
              <Page />
            </Suspense>
          </div>
        </main>
      </div>
      <Toaster position="top-right" richColors closeButton />
    </div>
  )
}
