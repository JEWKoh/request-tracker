import { create } from 'zustand'

// Shared UI state. It holds only ids and the acting user, never request objects,
// and nothing is persisted, so a refresh resets it.
type UiState = {
  selectedRequestId: string | null
  viewingAs: 'Alice' | 'Bob'
  selectRequest: (id: string) => void
  setViewingAs: (actor: 'Alice' | 'Bob') => void
}

export const useUiStore = create<UiState>()((set) => ({
  selectedRequestId: null,
  viewingAs: 'Alice',
  selectRequest: (id) => set({ selectedRequestId: id }),
  setViewingAs: (actor) => set({ viewingAs: actor }),
}))
