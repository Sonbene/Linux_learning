// Bundled English reader editions. Vietnamese remains the canonical identity/assessment source.
const bodies = import.meta.glob<string>('./lessons/*/lesson.en.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const labels = import.meta.glob<Record<string, string>>('./lessons/*/reader.en.json', {
  import: 'default',
  eager: true,
})
const lessonId = (path: string) => path.split('/')[2]
export const englishLessons: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(bodies).map(([path, body]) => [lessonId(path), body])),
)
export const englishReaderLabels = Object.freeze(Object.assign({}, ...Object.values(labels))) as Readonly<Record<string, string>>
export const hasEnglishLesson = (id: string | undefined) =>
  Boolean(id && Object.hasOwn(englishLessons, id))
