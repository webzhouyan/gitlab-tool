import { create } from 'zustand'
import type { AppConfig, GitCredential, GitRepo, PageKey, RefItem } from '@shared/types'

interface AppState {
  config: AppConfig
  ready: boolean
  page: PageKey
  branches: RefItem[]
  tags: RefItem[]
  defaultBranch: string | null
  refsLoading: boolean
  refsError: string | null
  setPage: (page: PageKey) => void
  init: () => Promise<void>
  reloadConfig: () => Promise<void>
  applyConfig: (updater: (config: AppConfig) => AppConfig) => void
  setCurrentRepo: (repoId: string | null) => Promise<void>
  setCurrentCredential: (credentialId: string | null) => Promise<void>
  refreshRefs: () => Promise<void>
}

function persist(config: AppConfig): void {
  void window.api.config.save(config)
}

export const useAppStore = create<AppState>((set, get) => ({
  config: {
    server: {
      baseUrl: undefined,
      ignoreSslErrors: false,
      protectedBranchPatterns: ['master', 'main', 'release/*']
    },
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

  setPage: (page) => set({ page }),

  init: async () => {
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
    set({
      config: next,
      branches: [],
      tags: [],
      defaultBranch: null,
      refsError: null
    })
    persist(next)
    await get().refreshRefs()
  },

  setCurrentCredential: async (credentialId) => {
    const next: AppConfig = { ...get().config, currentCredentialId: credentialId }
    set({ config: next, refsError: null })
    persist(next)
    await get().refreshRefs()
  },

  refreshRefs: async () => {
    const state = get()
    const repo = state.config.repos.find((item) => item.id === state.config.currentRepoId)
    const credential = state.config.credentials.find(
      (item) => item.id === state.config.currentCredentialId
    )

    if (!repo) {
      set({ branches: [], tags: [], defaultBranch: null, refsLoading: false, refsError: null })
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
