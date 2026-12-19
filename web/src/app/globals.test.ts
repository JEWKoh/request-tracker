import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')
const pageSource = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8')

// Vitest does not apply CSS in jsdom, so these tests read the file as text. This reader handles the
// plain rules in globals.css: a selector list, then declarations. A rule inside @media is read as a rule.
type Rule = { selectors: string[]; declarations: Map<string, string> }

function parseRules(source: string): Rule[] {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Rule[] = []
  for (const match of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const declarations = new Map<string, string>()
    for (const declaration of match[2].split(';')) {
      const colon = declaration.indexOf(':')
      if (colon > 0) declarations.set(declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim())
    }
    rules.push({ selectors: match[1].split(',').map((selector) => selector.trim()), declarations })
  }
  return rules
}

const rules = parseRules(css)

// The declarations of the rules that list exactly this selector, later rules overriding earlier ones.
function rule(selector: string): Map<string, string> {
  const merged = new Map<string, string>()
  for (const candidate of rules.filter((r) => r.selectors.includes(selector))) {
    for (const [property, value] of candidate.declarations) merged.set(property, value)
  }
  return merged
}

const root = rule(':root')

function property(name: string): string {
  const value = root.get(name)
  if (value === undefined) throw new Error(`${name} is not defined in :root`)
  return value
}

// Follows var(--name) references to the final value.
function resolve_(value: string): string {
  const reference = /^var\((--[\w-]+)\)$/.exec(value.trim())
  return reference ? resolve_(property(reference[1])) : value.trim()
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!match) throw new Error(`${hex} is not a six digit hex colour`)
  const [r, g, b] = [0, 2, 4].map((start) => {
    const channel = parseInt(match[1].slice(start, start + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(resolve_(foreground)), luminance(resolve_(background))].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

function declared(selector: string, name: string): string {
  const value = rule(selector).get(name)
  if (value === undefined) throw new Error(`${selector} has no ${name}`)
  return value
}

const toPx = (value: string) => (value.endsWith('rem') ? parseFloat(value) * 16 : parseFloat(value))

describe('globals.css', () => {
  it('T-4a.39 switches to two columns at min-width 768px, with no 50rem breakpoint, and the page query uses the same 768', () => {
    expect(css).toContain('min-width: 768px')
    expect(css).not.toContain('50rem')

    const narrow = /matchMedia\?*\.?\('\(max-width:\s*([\d.]+)px\)'\)/.exec(pageSource)
    expect(narrow).not.toBeNull()
    expect(Math.ceil(Number(narrow?.[1]))).toBe(768)
  })

  it('T-4a.40 defines the type scale, the spacing scale, --target-min and every badge property in :root', () => {
    const tones = ['neutral', 'info', 'success', 'danger']
    const names = [
      '--font-size-sm',
      '--font-size-base',
      '--font-size-lg',
      '--font-size-xl',
      '--line-height-base',
      '--line-height-heading',
      '--space-1',
      '--space-2',
      '--space-3',
      '--space-4',
      '--space-6',
      '--space-8',
      '--target-min',
      '--surface',
      '--surface-selected',
      '--placeholder',
      '--border',
      '--accent-hover',
      '--accent-active',
      '--badge-padding-x',
      '--badge-radius',
      '--badge-font-size',
      ...tones.flatMap((tone) => [`--badge-${tone}-bg`, `--badge-${tone}-fg`]),
    ]

    for (const name of names) expect(root.has(name), name).toBe(true)
  })

  it('T-4a.41 sets the base font size to at least 1rem, the base line height to at least 1.4, and every space to a multiple of 4px', () => {
    expect(toPx(property('--font-size-base'))).toBeGreaterThanOrEqual(16)
    expect(parseFloat(property('--line-height-base'))).toBeGreaterThanOrEqual(1.4)
    const spaces = [...root.keys()].filter((name) => name.startsWith('--space-'))
    expect(spaces.length).toBeGreaterThan(0)
    for (const name of spaces) expect(toPx(property(name)) % 4, name).toBe(0)
  })

  it('T-4a.42 colours the placeholder with --placeholder, which has at least 4.5:1 contrast on --surface', () => {
    expect(declared('.field input::placeholder', 'color')).toBe('var(--placeholder)')
    expect(contrast('var(--placeholder)', 'var(--surface)')).toBeGreaterThanOrEqual(4.5)
  })

  it('T-4a.43 gives each badge pair, the primary and disabled button text and the error colour at least 4.5:1 contrast', () => {
    for (const tone of ['neutral', 'info', 'success', 'danger']) {
      const badge = `.badge-${tone}`
      expect(declared(badge, 'background'), badge).toBe(`var(--badge-${tone}-bg)`)
      expect(declared(badge, 'color'), badge).toBe(`var(--badge-${tone}-fg)`)
      expect(contrast(declared(badge, 'color'), declared(badge, 'background')), badge).toBeGreaterThanOrEqual(4.5)
    }
    for (const selector of ['.button', '.button:hover:not(:disabled)', '.button:active:not(:disabled)']) {
      const text = rule(selector).get('color') ?? declared('.button', 'color')
      expect(contrast(text, declared(selector, 'background')), selector).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(declared('.button:disabled', 'color'), declared('.button:disabled', 'background'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast('var(--error)', 'var(--surface)')).toBeGreaterThanOrEqual(4.5)
  })

  it('T-4a.44 keeps a :focus-visible outline, removes no outline, and uses no transition or animation', () => {
    expect(declared(':focus-visible', 'outline')).toMatch(/^\d+px solid /)
    expect(css).not.toMatch(/outline:\s*(none|0)\b/)
    expect(css).not.toMatch(/transition|animation/)
  })

  it('T-4a.45 gives inputs, selects, buttons and list rows a min-height of --target-min', () => {
    const targets = rules.find((r) => r.declarations.get('min-height') === 'var(--target-min)')

    expect(targets?.selectors).toEqual(expect.arrayContaining(['.field input', '.field select', '.button', '.request-item']))
    expect(toPx(property('--target-min'))).toBeGreaterThanOrEqual(44)
  })

  it('T-4a.49 gives --border and --accent at least 3:1 against --surface, and takes the input, select and button borders from them', () => {
    expect(contrast('var(--border)', 'var(--surface)')).toBeGreaterThanOrEqual(3)
    expect(contrast('var(--accent)', 'var(--surface)')).toBeGreaterThanOrEqual(3)
    expect(declared('body', 'background')).toBe('var(--surface)')
    const borderColour = (selector: string) => {
      const values = rule(selector)
      return /var\((--[\w-]+)\)/.exec(values.get('border-color') ?? values.get('border') ?? '')?.[1]
    }
    expect(borderColour('.field input')).toBe('--border')
    expect(borderColour('.field select')).toBe('--border')
    expect(borderColour('.button')).toBe('--accent')
    expect(borderColour('.button-secondary')).toBe('--accent')
    expect(borderColour('.button:disabled')).toBe('--border')
  })
})
