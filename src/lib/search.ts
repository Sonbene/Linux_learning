function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('đ', 'd')
    .replace(/\s+/g, ' ')
    .trim()
}

// Index field values, so a schema property name never produces a result by itself.
function values(data: unknown): string {
  if (data == null) return ''
  if (typeof data === 'object') return Object.values(data).map(values).join('\n')
  return String(data)
}
export function contains(value: unknown, q: string) {
  const query = normalize(q)
  if (!query) return true
  const text = normalize(values(value))
  return query.split(' ').every((word) => text.includes(word))
}

export function ranked<T extends { name: string }>(entries: T[], query: string): T[] {
  const phrase = normalize(query)
  if (!phrase) return []
  const words = phrase.split(' ')
  // Preserve the catalog order among equal matches.
  return entries
    .flatMap((entry) => {
      const title = normalize(entry.name)
      const body = normalize(values(entry))
      const score =
        title === phrase
          ? 4
          : title.includes(phrase)
            ? 3
            : body.includes(phrase)
              ? 2
              : words.every((word) => body.includes(word))
                ? 1
                : 0
      return score ? [{ entry, score }] : []
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.entry)
}
