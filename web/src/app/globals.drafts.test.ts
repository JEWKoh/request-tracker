import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8')

// Vitest does not apply CSS in jsdom, so these tests read the file as text, as globals.test.ts does.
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
const NEW_CLASSES = ['.draft-list', '.draft-item', '.conflict-screen', '.conflict-field', '.conflict-option', '.conflict-actions']

// The rules whose selectors start with one of the classes that Part 5 adds.
const newRules = rules.filter((rule) => rule.selectors.some((selector) => NEW_CLASSES.some((name) => selector.startsWith(name))))

// A loop over no rules would pass, so each test that loops first checks that the rules exist.
function expectNewRules(): void {
  expect(newRules.length).toBeGreaterThanOrEqual(NEW_CLASSES.length)
}

function declarationsOf(selector: string): Map<string, string> {
  const merged = new Map<string, string>()
  for (const rule of rules.filter((r) => r.selectors.includes(selector))) {
    for (const [property, value] of rule.declarations) merged.set(property, value)
  }
  return merged
}

describe('globals.css rules for drafts and conflicts', () => {
  it('T-5.62 defines a rule for each class that the draft controls and the conflict screen use', () => {
    for (const name of NEW_CLASSES) {
      expect(
        rules.some((rule) => rule.selectors.includes(name)),
        name,
      ).toBe(true)
    }
  })

  it('T-5.62 gives each choice in the conflict screen a target of at least 44 px, taken from --target-min', () => {
    expect(declarationsOf('.conflict-option').get('min-height')).toBe('var(--target-min)')
    const targetMin = /--target-min:\s*([\d.]+)rem/.exec(css)
    expect(Number(targetMin?.[1]) * 16).toBeGreaterThanOrEqual(44)
  })

  it('T-5.62 takes every colour in the new rules from a custom property, and no value is a literal colour', () => {
    const colourProperties = ['color', 'background', 'background-color', 'border', 'border-color', 'outline', 'box-shadow']
    expectNewRules()
    for (const rule of newRules) {
      for (const [property, value] of rule.declarations) {
        if (!colourProperties.includes(property)) continue
        expect(value, `${rule.selectors.join(', ')} ${property}`).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl/i)
      }
    }
  })

  it('T-5.62 takes every space in the new rules from the --space scale or 0', () => {
    const spaceProperties = ['margin', 'padding', 'gap', 'row-gap', 'column-gap']
    expectNewRules()
    for (const rule of newRules) {
      for (const [property, value] of rule.declarations) {
        if (!spaceProperties.includes(property) && !/^(margin|padding)-/.test(property)) continue
        expect(value, `${rule.selectors.join(', ')} ${property}`).toMatch(/^(0|var\(--space-\d\))( (0|var\(--space-\d\)))*$/)
      }
    }
  })

  it('T-5.62 adds no fixed width, so the page still reflows at 320 px', () => {
    expectNewRules()
    for (const rule of newRules) {
      for (const property of ['width', 'min-width', 'flex-basis']) {
        const value = rule.declarations.get(property)
        if (value === undefined) continue
        expect(value, `${rule.selectors.join(', ')} ${property}`).not.toMatch(/\d(px|rem|em|ch|vw)\b/)
      }
    }
  })

  it('T-5.62 wraps long values in the conflict screen, so a long title cannot push the page wider', () => {
    expect(declarationsOf('.conflict-option').get('overflow-wrap')).toBe('anywhere')
    expect(declarationsOf('.draft-item').get('overflow-wrap')).toBe('anywhere')
  })

  it('T-5.62 adds no transition, animation or outline removal, and does not touch the header', () => {
    expectNewRules()
    const added = newRules.map((rule) => [...rule.declarations.keys()].join(' ')).join(' ')
    expect(added).not.toMatch(/transition|animation/)
    expect(newRules.some((rule) => rule.selectors.some((selector) => /^(header|h1)\b/.test(selector)))).toBe(false)
    expect(css).not.toMatch(/outline:\s*(none|0)\b/)
  })
})
