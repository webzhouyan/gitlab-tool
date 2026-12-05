import { BrowserWindow } from 'electron'
import type { ProgressEvent } from '../../shared/types'

export function emitProgress(event: ProgressEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send('git:progress', event)
    }
  }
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
