import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface ProtectedConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: React.ReactNode
  branchName: string
  confirmText?: string
  loading?: boolean
  onConfirm: () => void
}

export function ProtectedConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  branchName,
  confirmText = '确认操作',
  loading = false,
  onConfirm
}: ProtectedConfirmDialogProps): React.JSX.Element {
  const [value, setValue] = useState('')

  useEffect(() => {
    if (open) setValue('')
  }, [open])

  const matched = value.trim() === branchName

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs leading-relaxed text-amber-800">
            「{branchName}」命中本地重要分支保护规则。请输入完整分支名以确认操作。
          </p>
          <div className="space-y-1.5">
            <Label className="text-xs text-amber-900">分支名：{branchName}</Label>
            <Input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="输入完整分支名"
              className="h-8 font-mono text-xs"
              autoFocus
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            取消
          </Button>
          <Button
            variant="destructive"
            disabled={!matched || loading}
            onClick={() => {
              if (!matched) return
              onConfirm()
            }}
          >
            {loading ? '处理中...' : confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
