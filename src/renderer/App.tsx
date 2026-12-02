import { useEffect } from 'react'
import { Toaster } from 'sonner'
import { SidebarNav } from '@/components/SidebarNav'
import { TopContextBar } from '@/components/TopContextBar'
import { useAppStore } from '@/store/useAppStore'
import { BranchesPage } from '@/pages/BranchesPage'
import { TagsPage } from '@/pages/TagsPage'
import { MergeRequestPage } from '@/pages/MergeRequestPage'
import { FileEditorPage } from '@/pages/FileEditorPage'
import { ProjectsPage } from '@/pages/ProjectsPage'
import { TokensPage } from '@/pages/TokensPage'
import { InstancesPage } from '@/pages/InstancesPage'
import { LogsPage } from '@/pages/LogsPage'

const pages = {
  branches: BranchesPage,
  tags: TagsPage,
  'merge-requests': MergeRequestPage,
  'file-editor': FileEditorPage,
  projects: ProjectsPage,
  tokens: TokensPage,
  instances: InstancesPage,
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
            <Page />
          </div>
        </main>
      </div>
      <Toaster position="top-right" richColors closeButton />
    </div>
  )
}
