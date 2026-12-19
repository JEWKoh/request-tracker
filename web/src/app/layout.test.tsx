import { describe, expect, it } from 'vitest'
import * as layout from './layout'

type ViewportExport = { userScalable?: unknown; maximumScale?: unknown }

describe('RootLayout', () => {
  it('T-4a.48 exports no viewport that turns off zoom or sets a maximum scale', () => {
    const viewport: ViewportExport = Reflect.get(layout, 'viewport') ?? {}

    expect(viewport.userScalable).not.toBe(false)
    expect(viewport.userScalable).not.toBe('no')
    expect(viewport.maximumScale).toBeUndefined()
  })
})
