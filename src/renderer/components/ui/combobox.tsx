import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface ComboboxOption {
  value: string
  label: string
  description?: string
  icon?: React.ReactNode
}

interface ComboboxProps {
  value: string | null
  onChange: (value: string | null) => void
  options: ComboboxOption[]
  placeholder?: string
  searchPlaceholder?: string
  allowCustom?: boolean
  disabled?: boolean
  emptyText?: string
  className?: string
}

export function Combobox({
  value,
  onChange,
  options,
  placeholder = '请选择',
  searchPlaceholder = '搜索...',
  allowCustom = false,
  disabled = false,
  emptyText = '无匹配项',
  className
}: ComboboxProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setKeyword('')
    setActiveIndex(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  const selected = options.find((option) => option.value === value)
  const display = selected?.label ?? value ?? ''

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return options
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(kw) ||
        (option.description ?? '').toLowerCase().includes(kw) ||
        option.value.toLowerCase().includes(kw)
    )
  }, [options, keyword])

  const customValue = keyword.trim()
  const showCustom =
    allowCustom && customValue.length > 0 && !options.some((option) => option.value === customValue)
  const total = filtered.length + (showCustom ? 1 : 0)

  useEffect(() => {
    setActiveIndex(0)
  }, [keyword, options.length])

  useEffect(() => {
    if (!open) return
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
    node?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  const choose = (next: string): void => {
    onChange(next)
    setOpen(false)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(index + 1, Math.max(total - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (activeIndex < filtered.length) choose(filtered[activeIndex].value)
      else if (showCustom) choose(customValue)
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            'flex h-8 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-2.5 text-sm shadow-sm transition-colors hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-50',
            !value && 'text-muted-foreground',
            className
          )}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              setOpen(true)
            }
          }}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {selected?.icon}
            <span className="truncate">{display || placeholder}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[280px] overflow-hidden p-0">
        <div className="flex items-center gap-2 border-b px-2.5 py-2">
          <Search className="h-3.5 w-3.5 text-muted-foreground" />
          <input
            ref={inputRef}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={searchPlaceholder}
            className="h-6 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div ref={listRef} className="max-h-64 overflow-y-auto py-1">
          {filtered.length === 0 && !showCustom && (
            <div className="px-3 py-5 text-center text-xs text-muted-foreground">{emptyText}</div>
          )}
          {filtered.map((option, index) => (
            <button
              key={option.value}
              type="button"
              data-index={index}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(option.value)}
              className={cn(
                'flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm',
                activeIndex === index ? 'bg-accent' : 'hover:bg-accent'
              )}
            >
              {option.icon}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{option.label}</span>
                {option.description && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {option.description}
                  </span>
                )}
              </span>
              {option.value === value && <Check className="h-3.5 w-3.5 text-primary" />}
            </button>
          ))}
          {showCustom && (
            <button
              type="button"
              data-index={filtered.length}
              onMouseEnter={() => setActiveIndex(filtered.length)}
              onClick={() => choose(customValue)}
              className={cn(
                'flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm',
                activeIndex === filtered.length ? 'bg-accent' : 'hover:bg-accent'
              )}
            >
              <span className="text-muted-foreground">使用</span>
              <span className="truncate font-mono">{customValue}</span>
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
