import { create } from 'zustand'

export type Mode = 'fix' | 'order' | 'jobs'
export type Toast = { id: number; tone: 'info' | 'success' | 'warning' | 'error'; title: string; message?: string }

type UiState = {
  mode: Mode
  paletteOpen: boolean
  shortcutsOpen: boolean
  toasts: Toast[]
  /** Increment to ask the map to re-fit the current content. */
  fitNonce: number
  setMode: (m: Mode) => void
  setPalette: (o: boolean) => void
  setShortcuts: (o: boolean) => void
  toast: (t: Omit<Toast, 'id'>) => void
  dismiss: (id: number) => void
  refit: () => void
}

let nextId = 1
export const useUi = create<UiState>((set) => ({
  mode: 'fix',
  paletteOpen: false,
  shortcutsOpen: false,
  toasts: [],
  fitNonce: 0,
  setMode: (mode) => set({ mode }),
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setShortcuts: (shortcutsOpen) => set({ shortcutsOpen }),
  toast: (t) => {
    const id = nextId++
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), t.tone === 'error' ? 8000 : 4500)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
  refit: () => set((s) => ({ fitNonce: s.fitNonce + 1 })),
}))
