import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import type { OperationLogEntry } from '../../shared/types'

const MAX_LOGS = 500

function getLogsPath(): string {
  return path.join(app.getPath('appData'), 'GitLabTool', 'logs.json')
}

function readLogs(): OperationLogEntry[] {
  try {
    const raw = fs.readFileSync(getLogsPath(), 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as OperationLogEntry[]) : []
  } catch {
    return []
  }
}

function writeLogs(logs: OperationLogEntry[]): void {
  const target = getLogsPath()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(logs.slice(0, MAX_LOGS), null, 2), 'utf8')
  fs.renameSync(tmp, target)
}

export function listLogs(): OperationLogEntry[] {
  return readLogs()
}

export function clearLogs(): void {
  writeLogs([])
}

export async function addLog(entry: Omit<OperationLogEntry, 'id' | 'timestamp'>): Promise<void> {
  try {
    const logs = readLogs()
    logs.unshift({
      ...entry,
      id: randomUUID(),
      timestamp: new Date().toISOString()
    })
    writeLogs(logs)
  } catch {
    /* 日志写入失败不影响主流程 */
  }
}
