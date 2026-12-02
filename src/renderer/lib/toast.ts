import { toast as sonnerToast } from 'sonner'

type ToastFn = (message: string) => void

export const toast: {
  success: ToastFn
  error: ToastFn
  info: ToastFn
  warning: ToastFn
} = {
  success: (message) => sonnerToast.success(message),
  error: (message) => sonnerToast.error(message),
  info: (message) => sonnerToast.info(message),
  warning: (message) => sonnerToast.warning(message)
}
