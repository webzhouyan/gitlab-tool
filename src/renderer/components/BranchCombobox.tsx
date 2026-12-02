import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, GitBranch, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'

interface BranchComboboxProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  allowCustom?: boolean
  className?: string
  disabled?: boolean
}

export function BranchCombobox({
  value,
  onChange,
  placeholder = '选择或输入分支',
  allowCustom = true,
  className,
  disabled
}: BranchComboboxProps): React.JSX.Element {
  const branches = useAppStore((state) => state.branches)
  const [open, setOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const sortedBranches = useMemo(
    () =>
      [...branches].sort((a, b) => {
        if (a.default !== b.default) return a.default ? -1 : 1
        return a.name.localeCompare(b.name)
      }),
    [branches]
  )

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return sortedBranches
    return sortedBranches.filter((branch) => branch.name.toLowerCase().includes(kw))
  }, [sortedBranches, keyword])

  useEffect(() => {
    if (!open) return
    setKeyword('')
    setActiveIndex(0)
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
    node?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  const choose = (next: string): void => {
    onChange(next)
    setOpen(false)
  }

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (filtered[activeIndex]) choose(filtered[activeIndex].name)
      else if (allowCustom && keyword.trim()) choose(keyword.trim())
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className={cn('relative', className)}>
          <Input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setOpen(true)
              }
            }}
            placeholder={placeholder}
            disabled={disabled}
            className="h-8 pr-8 font-mono text-xs"
          />
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
              title="选择分支"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent className="w-[320px] max-w-[90vw] overflow-hidden p-0">
        <div className="flex items-center gap-2 border-b px-2.5 py-2">
          <Search className="h-3.5 w-3.5 text-muted-foreground" />
          <input
            ref={searchRef}
            value={keyword}
            onChange={(event) => {
              setKeyword(event.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="搜索远程分支..."
            className="h-6 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div ref={listRef} className="max-h-64 overflow-y-auto py-1">
          {filtered.length === 0 && (
            <div className="px-3 py-5 text-center text-xs text-muted-foreground">
              没有匹配的远程分支
            </div>
          )}
          {filtered.map((branch, index) => (
            <button
              key={branch.name}
              type="button"
              data-index={index}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(branch.name)}
              className={cn(
                'flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm',
                activeIndex === index ? 'bg-accent' : 'hover:bg-accent'
              )}
            >
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-xs">{branch.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {branch.default ? '默认分支' : branch.commit?.short_id}
                </span>
              </span>
              {branch.name === value && <Check className="h-3.5 w-3.5 text-primary" />}
            </button>
          ))}
        </div>
        {allowCustom && (
          <div className="border-t bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            可直接输入任意 Tag 或 Commit 哈希
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
