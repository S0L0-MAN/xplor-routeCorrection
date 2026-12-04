import { useEffect, useRef, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'

/** Accessible dialog: Esc closes, focus is trapped inside and restored on close. */
export function Modal({
  open, onClose, label, children, variant = 'center', className,
}: {
  open: boolean
  onClose: () => void
  label: string
  children: ReactNode
  variant?: 'center' | 'sheet' | 'top'
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const t = setTimeout(() => {
      const first = ref.current?.querySelector<HTMLElement>('[data-autofocus], input, button, [tabindex]:not([tabindex="-1"])')
      first?.focus()
    }, 30)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current() }
      if (e.key !== 'Tab' || !ref.current) return
      const items = [...ref.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')]
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', onKey, true)
      prev?.focus?.()
    }
  }, [open])

  const pos = {
    center: 'items-center justify-center p-4',
    sheet: 'items-stretch justify-end p-3 md:p-4',
    top: 'items-start justify-center px-4 pt-[12vh]',
  }[variant]
  const anim = variant === 'sheet'
    ? { initial: { x: 40, opacity: 0 }, animate: { x: 0, opacity: 1 }, exit: { x: 40, opacity: 0 } }
    : { initial: { y: -6, opacity: 0 }, animate: { y: 0, opacity: 1 }, exit: { y: -6, opacity: 0 } }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={clsx('fixed inset-0 z-[70] flex', pos)}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-ink/25" onClick={onClose} aria-hidden />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            {...anim}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={clsx('paper relative flex flex-col overflow-hidden rounded-[2px] border border-ink shadow-[6px_6px_0_0_var(--rule)]', className)}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
