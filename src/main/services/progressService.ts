import { BrowserWindow } from 'electron'
import type { ProgressEvent } from '../../shared/types'

const THROTTLE_MS = 200

interface LastProgress {
  at: number
  phase: string
  loaded: number
}

const lastProgress = new Map<string, LastProgress>()

export function emitProgress(event: ProgressEvent): void {
  const total = event.total ?? 0
  const completed = total > 0 && event.loaded >= total
  const now = Date.now()
  const last = lastProgress.get(event.taskId)

  const shouldSend =
    !last ||
    last.phase !== event.phase ||
    completed ||
    now - last.at >= THROTTLE_MS

  if (!shouldSend) return

  lastProgress.set(event.taskId, { at: now, phase: event.phase, loaded: event.loaded })
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send('git:progress', event)
    }
  }
}

export function clearProgress(taskId: string): void {
  lastProgress.delete(taskId)
}

const PHASE_LABELS: Record<string, string> = {
  'Counting objects': '统计对象',
  'Compressing objects': '压缩对象',
  'Receiving objects': '接收对象',
  'Resolving deltas': '解析差异',
  'Writing objects': '写入对象',
  'Updating references': '更新引用',
  'Analyzing workdir': '分析工作区'
}

export function translatePhase(phase: string): string {
  return PHASE_LABELS[phase] ?? phase
}
