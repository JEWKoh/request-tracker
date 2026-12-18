import { create } from 'zustand'

// Shared UI state. It holds only ids, never request objects, and nothing is persisted.
type UiState = {
  selectedRequestId: string | null
  selectRequest: (id: string) => void
}

export const useUiStore = create<UiState>()((set) => ({
  selectedRequestId: null,
  selectRequest: (id) => set({ selectedRequestId: id }),
}))
