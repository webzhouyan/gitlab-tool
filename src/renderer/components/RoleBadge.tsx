import type { CredentialRole } from '@shared/types'
import { cn } from '@/lib/utils'

export const ROLE_META: Record<CredentialRole, { label: string; className: string }> = {
  readonly: {
    label: '只读',
    className: 'border-slate-200 bg-slate-100 text-slate-600'
  },
  dev: {
    label: '开发',
    className: 'border-blue-200 bg-blue-50 text-blue-700'
  },
  release: {
    label: '发版',
    className: 'border-orange-200 bg-orange-50 text-orange-700'
  }
}

export function RoleBadge({
  role,
  className
}: {
  role: CredentialRole
  className?: string
}): React.JSX.Element {
  const meta = ROLE_META[role] ?? ROLE_META.dev
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
        meta.className,
        className
      )}
    >
      {meta.label}
    </span>
  )
}
