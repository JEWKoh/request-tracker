import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { useUiStore } from './src/shared/hooks/useUiStore'

// Vitest globals are off, so Testing Library does not clean up on its own.
// The Zustand store lives for the whole test file, so it is reset here as well.
afterEach(() => {
  cleanup()
  useUiStore.setState(useUiStore.getInitialState(), true)
})
