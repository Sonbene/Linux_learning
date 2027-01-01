import { CourseText, useLocale } from '../lib/locale'
import { createElement, type ReactNode } from 'react'

export type FormulaRow = { label: string; expression: string; detail: string }

/** Deliberately small authoring format, not an evaluator or a LaTeX interpreter. */
export function parseFormula(source: string): FormulaRow[] | null {
  const rows = source
    .trim()
    .split('\n')
    .filter((line) => line.trim())
  if (!rows.length) return null
  const result: FormulaRow[] = []
  for (const line of rows) {
    const fields = line.split('::').map((field) => field.trim())
    if (fields.length !== 3 || fields.some((field) => !field)) return null
    result.push({ label: fields[0], expression: fields[1], detail: fields[2] })
  }
  return result
}

// Only explicit pow(base;exponent) and frac(numerator;denominator) create
// structured math. In particular, C's ^ operator is never interpreted as a power.
const structured = /(?:pow|frac)\([^();]+;[^();]+\)/g
const tokens = /0[xX][0-9a-fA-F]+|\d+(?:[.,]\d+)?|[A-Za-z_][A-Za-z_0-9]*|[^\s]/gu
const operators = new Set(['mod', 'xor', 'AND', 'OR', 'NOT'])

function plainMath(value: string): ReactNode[] {
  return (value.match(tokens) || []).map((token, index) => {
    const tag = /^\d/.test(token)
      ? 'mn'
      : /^[A-Za-z_]/.test(token) && !operators.has(token)
        ? 'mi'
        : 'mo'
    return createElement(tag, { key: index, ...(tag === 'mi' ? { mathvariant: 'normal' } : {}) }, token)
  })
}

function mathParts(expression: string): ReactNode[] {
  const result: ReactNode[] = []
  let start = 0
  for (const match of expression.matchAll(structured)) {
    const index = match.index!
    const [left, right] = match[0].slice(match[0].indexOf('(') + 1, -1).split(';')
    result.push(
      createElement('mrow', { key: 'text-' + index }, ...plainMath(expression.slice(start, index))),
    )
    result.push(
      createElement(
        match[0].startsWith('pow') ? 'msup' : 'mfrac',
        { key: 'math-' + index },
        createElement(
          'mrow',
          null,
          ...plainMath(match[0].startsWith('pow') && /[+−×÷/=]/u.test(left) ? '(' + left + ')' : left),
        ),
        createElement('mrow', null, ...plainMath(right)),
      ),
    )
    start = index + match[0].length
  }
  result.push(createElement('mrow', { key: 'end' }, ...plainMath(expression.slice(start))))
  return result
}

export function Formula({ source, course = true }: { source: string; course?: boolean }) {
  const { t } = useLocale()

  const rows = parseFormula(source)
  if (!rows) return <pre className="formulaFallback">{source}</pre>
  return (
    <figure className="formulaCard" aria-label={t('Công thức và diễn giải')}>
      {rows.map(({ label, expression, detail }, index) => (
        <div className="formulaRow" key={index}>
          <div className="formulaLabel">{course ? <CourseText text={label} /> : label}</div>
          <div
            className="formulaScroll"
            translate="no"
            tabIndex={0}
            aria-label={label + t(' · cuộn ngang khi cần')}
          >
            {createElement(
              'math',
              { display: 'block', 'aria-label': expression },
              createElement('mrow', null, ...mathParts(expression)),
            )}
          </div>
          <div className="formulaDetail">{course ? <CourseText text={detail} /> : detail}</div>
        </div>
      ))}
    </figure>
  )
}
