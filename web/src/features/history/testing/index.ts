// Test-only entry point for the tests of the history feature and the page. It is not exported from the
// feature's index.ts, so production code never imports it.
export { conflicted, draftFor, draftId, fakeDraftClient, merged } from './fakeDraftClient'
export type { FakeDraftClient } from './fakeDraftClient'
export { renderWithDrafts } from './renderWithDrafts'
