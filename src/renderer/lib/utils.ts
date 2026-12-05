import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type { RefItem } from '@shared/types'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export type RefSortDirection = 'asc' | 'desc'

export function sortRefs(
  items: RefItem[],
  direction: RefSortDirection = 'desc',
  defaultFirst = false
): RefItem[] {
  const factor = direction === 'asc' ? 1 : -1
  return [...items].sort((left, right) => {
    if (defaultFirst && Boolean(left.isDefault) !== Boolean(right.isDefault)) {
      return left.isDefault ? -1 : 1
    }
    return (
      factor *
      left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' })
    )
  })
}

export function maskToken(token: string): string {
  if (!token) return '****'
  if (token.length <= 4) return '****'
  const tail = token.slice(-4)
  if (token.startsWith('glpat-')) return `glpat-****${tail}`
  return `****${tail}`
}

export function formatTime(value?: string | number | null): string {
  if (value === null || value === undefined || value === '') return '-'
  const date = typeof value === 'number' ? new Date(value) : new Date(value)
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : '-'
  const pad = (item: number): string => String(item).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function shortHash(hash?: string | null): string {
  if (!hash) return '-'
  return hash.slice(0, 8)
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
