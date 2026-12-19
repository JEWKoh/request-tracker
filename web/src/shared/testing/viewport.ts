import { vi } from 'vitest'

type Restore = () => void

// jsdom has no layout, no `matchMedia` and no `scrollIntoView`. This stubs a viewport of the given
// width in px. `matchMedia` answers `min-width` and `max-width` queries for that width, and the
// returned `scrollIntoView` mock records the calls. Call `restore` after the test.
export function stubViewport(width: number): { scrollIntoView: ReturnType<typeof vi.fn>; restore: Restore } {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /\(min-width:\s*([\d.]+)px\)/.exec(query)
    const max = /\(max-width:\s*([\d.]+)px\)/.exec(query)
    const matches = (min ? width >= Number(min[1]) : true) && (max ? width <= Number(max[1]) : true)
    return { matches, media: query }
  })
  const scrollIntoView = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
  return {
    scrollIntoView,
    restore: () => {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    },
  }
}
