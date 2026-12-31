import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Formula, parseFormula } from '../src/components/Formula'
import { modules, ready } from '../src/content'

describe('authored formulas', () => {
  it('validates all formula fences and preserves every field', () => {
    let count = 0
    for (const { id } of ready) {
      const source = modules[id]!.markdown
      for (const [, body] of source.matchAll(/^\x60{3}formula\n([\s\S]*?)^\x60{3}/gm)) {
        const rows = parseFormula(body)
        expect(rows, id).not.toBeNull()
        count += rows!.length
        expect(rows!.every(({ label, expression, detail }) => label && expression && detail)).toBe(true)
      }
    }
    expect(count).toBeGreaterThan(40)
  })

  it('renders power, fraction, normal operators and literal C caret without evaluating content', () => {
    const source = 'Power :: pow(1−p;N) :: Independent trials\nFraction :: frac(a;b) :: ratio\nXOR :: a ^ b :: literal C'
    const html = renderToStaticMarkup(createElement(Formula, { source }))
    expect(html).toContain('<msup>')
    expect(html).toContain('<mfrac>')
    expect(html).toContain('<mo>^</mo>')
    expect(html.match(/<math /g)).toHaveLength(3)
    expect(html).toContain('<mo>(</mo>')
    expect(html).toContain('<mo>)</mo>')
  })

  it('keeps malformed data readable and never injects HTML', () => {
    expect(parseFormula('missing :: detail')).toBeNull()
    expect(parseFormula('label :: a :: detail :: extra')).toBeNull()
    const html = renderToStaticMarkup(createElement(Formula, { source: '<script>alert(1)</script>' }))
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
    const escaped = renderToStaticMarkup(createElement(Formula, { source: 'Test :: x < y :: <img src=x>' }))
    expect(escaped).toContain('&lt;img src=x&gt;')
    expect(escaped).not.toContain('<img')
  })
})
