import { create } from 'zustand'
import type { AppConfig, BranchDto, GitLabInstance, PageKey, ProjectEntry, TokenEntry } from '@shared/types'

interface AppState {
  config: AppConfig
  ready: boolean
  page: PageKey
  branches: BranchDto[]
  branchesLoading: boolean
  branchError: string | null
  setPage: (page: PageKey) => void
  init: () => Promise<void>
  reloadConfig: () => Promise<void>
  applyConfig: (updater: (config: AppConfig) => AppConfig) => void
  setCurrentInstance: (instanceId: string | null) => void
  setCurrentToken: (tokenId: string | null) => void
  setCurrentProject: (projectId: string | null) => Promise<void>
  refreshBranches: () => Promise<void>
}

function persist(config: AppConfig): void {
  void window.api.config.save(config)
}

export const useAppStore = create<AppState>((set, get) => ({
  config: {
    instances: [],
    tokens: [],
    projects: [],
    currentInstanceId: null,
    currentTokenId: null,
    currentProjectId: null
  },
  ready: false,
  page: 'branches',
  branches: [],
  branchesLoading: false,
  branchError: null,

  setPage: (page) => set({ page }),

  init: async () => {
    const config = await window.api.config.load()
    const instance = config.instances.find((item) => item.id === config.currentInstanceId)
    if (!instance) {
      config.currentInstanceId = null
      config.currentTokenId = null
      config.currentProjectId = null
    } else {
      const token = config.tokens.find(
        (item) => item.id === config.currentTokenId && item.instanceId === instance.id
      )
      if (!token) config.currentTokenId = null
      const project = config.projects.find(
        (item) => item.id === config.currentProjectId && item.instanceId === instance.id
      )
      if (!project) config.currentProjectId = null
    }
    set({ config, ready: true })
    persist(config)
    if (config.currentProjectId) {
      void get().refreshBranches()
    }
  },

  reloadConfig: async () => {
    const config = await window.api.config.load()
    set({ config })
  },

  applyConfig: (updater) => {
    const next = updater(get().config)
    set({ config: next })
    persist(next)
  },

  setCurrentInstance: (instanceId) => {
    const config = get().config
    const tokens = config.tokens.filter((item) => item.instanceId === instanceId)
    const tokenId = tokens.length === 1 ? tokens[0].id : null
    const next: AppConfig = {
      ...config,
      currentInstanceId: instanceId,
      currentTokenId: tokenId,
      currentProjectId: null
    }
    set({ config: next, branches: [], branchError: null })
    persist(next)
  },

  setCurrentToken: (tokenId) => {
    const next: AppConfig = { ...get().config, currentTokenId: tokenId }
    set({ config: next })
    persist(next)
    if (next.currentProjectId) {
      void get().refreshBranches()
    }
  },

  setCurrentProject: async (projectId) => {
    const next: AppConfig = { ...get().config, currentProjectId: projectId }
    set({ config: next, branches: [], branchError: null })
    persist(next)
    await get().refreshBranches()
  },

  refreshBranches: async () => {
    const state = get()
    const config = state.config
    const instance = config.instances.find((item) => item.id === config.currentInstanceId)
    const token = config.tokens.find((item) => item.id === config.currentTokenId)
    const project = config.projects.find((item) => item.id === config.currentProjectId)

    if (!instance || !token || !project) {
      set({ branches: [], branchesLoading: false, branchError: null })
      return
    }

    set({ branchesLoading: true, branchError: null })
    const result = await window.api.gitlab.listBranches(instance, token.token, project)
    if (result.ok) {
      set({ branches: result.data, branchesLoading: false })
    } else {
      set({ branches: [], branchesLoading: false, branchError: result.message })
    }
  }
}))

export function useCurrentInstance(): GitLabInstance | null {
  return useAppStore(
    (state) => state.config.instances.find((item) => item.id === state.config.currentInstanceId) ?? null
  )
}

export function useCurrentToken(): TokenEntry | null {
  return useAppStore(
    (state) => state.config.tokens.find((item) => item.id === state.config.currentTokenId) ?? null
  )
}

export function useCurrentProject(): ProjectEntry | null {
  return useAppStore(
    (state) => state.config.projects.find((item) => item.id === state.config.currentProjectId) ?? null
  )
}
