import { create } from 'zustand'

// A draft that this page created. history has no endpoint that lists drafts, so the page keeps the ids
// it needs to merge each one. It holds no values and no conflicts.
export type DraftRef = { draftId: string; requestId: string; branchEventId: string }

// Shared UI state. It holds only ids and the acting user, never request objects,
// and nothing is persisted, so a refresh resets it.
type UiState = {
  selectedRequestId: string | null
  viewingAs: 'Alice' | 'Bob'
  drafts: DraftRef[]
  selectRequest: (id: string) => void
  setViewingAs: (actor: 'Alice' | 'Bob') => void
  addDraft: (draft: DraftRef) => void
  removeDraft: (draftId: string) => void
}

export const useUiStore = create<UiState>()((set) => ({
  selectedRequestId: null,
  viewingAs: 'Alice',
  drafts: [],
  selectRequest: (id) => set({ selectedRequestId: id }),
  setViewingAs: (actor) => set({ viewingAs: actor }),
  addDraft: (draft) => set((state) => ({ drafts: [...state.drafts, draft] })),
  removeDraft: (draftId) => set((state) => ({ drafts: state.drafts.filter((draft) => draft.draftId !== draftId) })),
}))
