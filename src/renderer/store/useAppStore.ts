import { create } from 'zustand'
import type {
  AppConfig,
  GitCredential,
  GitRepo,
  HydratedRef,
  PageKey,
  ProgressEvent,
  RefItem
} from '@shared/types'
import { uuid } from '@/lib/utils'

interface AppState {
  config: AppConfig
  ready: boolean
  page: PageKey
  branches: RefItem[]
  tags: RefItem[]
  defaultBranch: string | null
  refsLoading: boolean
  refsError: string | null
  hydrateTaskId: string | null
  hydrateProgress: ProgressEvent | null
  setPage: (page: PageKey) => void
  init: () => Promise<void>
  reloadConfig: () => Promise<void>
  applyConfig: (updater: (config: AppConfig) => AppConfig) => void
  setCurrentRepo: (repoId: string | null) => Promise<void>
  setCurrentCredential: (credentialId: string | null) => Promise<void>
  refreshRefs: (options?: { rehydrate?: boolean }) => Promise<void>
  cancelHydration: () => Promise<void>
}

export function sortRefs(items: RefItem[]): RefItem[] {
  return [...items].sort((left, right) => {
    const leftTime = left.commit?.timestamp
    const rightTime = right.commit?.timestamp
    if (leftTime !== undefined && rightTime !== undefined) return rightTime - leftTime
    if (leftTime !== undefined) return -1
    if (rightTime !== undefined) return 1
    return left.name.localeCompare(right.name, undefined, { numeric: true })
  })
}

function mergeHydrated(refs: RefItem[], hydrated: HydratedRef[], type: 'branch' | 'tag'): RefItem[] {
  const commits = new Map(
    hydrated.filter((item) => item.type === type).map((item) => [item.name, item.commit])
  )
  if (commits.size === 0) return refs
  return sortRefs(
    refs.map((item) => (commits.has(item.name) ? { ...item, commit: commits.get(item.name)! } : item))
  )
}

function persist(config: AppConfig): void {
  void window.api.config.save(config)
}

export const useAppStore = create<AppState>((set, get) => ({
  config: {
    server: { baseUrl: undefined, ignoreSslErrors: false, protectedBranchPatterns: ['master', 'main', 'release/*'] },
    credentials: [],
    repos: [],
    currentCredentialId: null,
    currentRepoId: null
  },
  ready: false,
  page: 'branches',
  branches: [],
  tags: [],
  defaultBranch: null,
  refsLoading: false,
  refsError: null,
  hydrateTaskId: null,
  hydrateProgress: null,

  setPage: (page) => set({ page }),

  init: async () => {
    window.api.git.onProgress((event) => {
      if (event.taskId === get().hydrateTaskId) {
        set({ hydrateProgress: event })
      }
    })
    const config = await window.api.config.load()
    if (!config.repos.some((item) => item.id === config.currentRepoId)) {
      config.currentRepoId = null
    }
    if (!config.credentials.some((item) => item.id === config.currentCredentialId)) {
      config.currentCredentialId = null
    }
    if (!config.currentRepoId && config.repos.length > 0) {
      config.currentRepoId = config.repos.find((item) => item.isPinned)?.id ?? config.repos[0].id
    }
    if (!config.currentCredentialId && config.credentials.length > 0) {
      config.currentCredentialId = config.credentials[0].id
    }
    set({ config, ready: true })
    persist(config)
    if (config.currentRepoId) {
      void get().refreshRefs()
    }
  },

  reloadConfig: async () => {
    const config = await window.api.config.load()
    set({ config })
    if (config.currentRepoId) {
      void get().refreshRefs()
    }
  },

  applyConfig: (updater) => {
    const next = updater(get().config)
    set({ config: next })
    persist(next)
  },

  setCurrentRepo: async (repoId) => {
    const next: AppConfig = { ...get().config, currentRepoId: repoId }
    await get().cancelHydration()
    set({
      config: next,
      branches: [],
      tags: [],
      defaultBranch: null,
      refsError: null,
      hydrateProgress: null
    })
    persist(next)
    await get().refreshRefs()
  },

  setCurrentCredential: async (credentialId) => {
    const next: AppConfig = { ...get().config, currentCredentialId: credentialId }
    await get().cancelHydration()
    set({ config: next, refsError: null, hydrateProgress: null })
    persist(next)
    await get().refreshRefs()
  },

  refreshRefs: async (options) => {
    const state = get()
    const repo = state.config.repos.find((item) => item.id === state.config.currentRepoId)
    const credential = state.config.credentials.find(
      (item) => item.id === state.config.currentCredentialId
    )

    if (!repo) {
      set({
        branches: [],
        tags: [],
        defaultBranch: null,
        refsLoading: false,
        refsError: null
      })
      return
    }
    if (!credential) {
      set({
        branches: [],
        tags: [],
        defaultBranch: null,
        refsLoading: false,
        refsError: '请先在顶部选择凭据'
      })
      return
    }

    await get().cancelHydration()
    set({ refsLoading: true, refsError: null })

    const result = await window.api.git.listRefs(repo, credential, state.config.server)
    if (!result.ok) {
      set({
        branches: [],
        tags: [],
        defaultBranch: null,
        refsLoading: false,
        refsError: result.message
      })
      return
    }

    set({
      branches: result.data.branches,
      tags: result.data.tags,
      defaultBranch: result.data.defaultBranch,
      refsLoading: false
    })

    const latest = get()
    const current = latest.config.repos.find((item) => item.id === repo.id)
    if (current && current.defaultBranch !== result.data.defaultBranch) {
      const next: AppConfig = {
        ...latest.config,
        repos: latest.config.repos.map((item) =>
          item.id === repo.id ? { ...item, defaultBranch: result.data.defaultBranch } : item
        )
      }
      set({ config: next })
      persist(next)
    }

    if (options?.rehydrate === false) return

    const missingBranches = result.data.branches.filter((item) => !item.commit)
    const missingTags = result.data.tags.filter((item) => !item.commit)
    if (missingBranches.length === 0 && missingTags.length === 0) return

    const taskId = uuid()
    set({ hydrateTaskId: taskId, hydrateProgress: null })
    const hydrated = await window.api.git.hydrateRefTimes(
      repo,
      credential,
      state.config.server,
      { branches: missingBranches, tags: missingTags },
      taskId
    )

    const stillCurrent =
      get().hydrateTaskId === taskId &&
      get().config.currentRepoId === repo.id &&
      get().config.currentCredentialId === credential.id
    if (!stillCurrent) return

    if (hydrated.ok) {
      set((previous) => ({
        branches: mergeHydrated(previous.branches, hydrated.data.items, 'branch'),
        tags: mergeHydrated(previous.tags, hydrated.data.items, 'tag'),
        hydrateTaskId: null,
        hydrateProgress: null
      }))
    } else {
      set({ hydrateTaskId: null, hydrateProgress: null })
    }
  },

  cancelHydration: async () => {
    const taskId = get().hydrateTaskId
    if (taskId) {
      await window.api.git.cancelTask(taskId)
    }
    set({ hydrateTaskId: null, hydrateProgress: null })
  }
}))

export function useCurrentRepo(): GitRepo | null {
  return useAppStore(
    (state) => state.config.repos.find((item) => item.id === state.config.currentRepoId) ?? null
  )
}

export function useCurrentCredential(): GitCredential | null {
  return useAppStore(
    (state) =>
      state.config.credentials.find((item) => item.id === state.config.currentCredentialId) ?? null
  )
}

export function useIsReadonly(): boolean {
  return useAppStore(
    (state) =>
      state.config.credentials.find((item) => item.id === state.config.currentCredentialId)?.role ===
      'readonly'
  )
}
