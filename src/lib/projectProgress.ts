import type { Project, EvidenceTier, Milestone } from '../content/projects'
export type ProjectRecord = {
  tier: EvidenceTier
  status: 'NOT_RUN' | 'PASS' | 'FAIL'
  prediction: string
  actual: string
  artifact: string
  reflection: string
  updated: number
}
export type ProjectWork = Record<string, ProjectRecord>
export const blankRecord = (tier: EvidenceTier): ProjectRecord => ({
  tier, status: 'NOT_RUN', prediction: '', actual: '', artifact: '', reflection: '', updated: 0,
})
export const hasEvidence = (r: ProjectRecord) =>
  !!(r.prediction.trim() && r.actual.trim() && r.artifact.trim() && r.reflection.trim())
export function validPass(m: Milestone, r: ProjectRecord | undefined) {
  return !!r && r.tier === m.tier && r.status === 'PASS' && hasEvidence(r)
}
export function projectCompletion(p: Project, work: ProjectWork) {
  const passed = p.milestones.filter(m => validPass(m, work[m.id])).length
  return { passed, total: p.milestones.length, percent: Math.round(100 * passed / p.milestones.length),
    next: p.milestones.find(m => !validPass(m, work[m.id])) }
}
export function projectReport(p: Project, work: ProjectWork) {
  const progress = projectCompletion(p, work)
  return [
    '# ' + p.id.toUpperCase() + ' — ' + p.title,
    'Báo cáo cá nhân · Self-reported learning evidence, not product qualification.',
    `Kết quả tự ghi: ${progress.passed}/${progress.total} milestones.`,
    'Kiểm và ẩn thông tin riêng trước khi chia sẻ; HOST không thay GUEST/HW.',
    ...p.milestones.map(m => {
      const r = work[m.id] ?? blankRecord(m.tier)
      const status = r.status === 'PASS' && !validPass(m,r) ? 'NOT_RUN (invalid or wrong tier)' : r.status
      return ['## ' + m.title, 'Tier yêu cầu: ' + m.tier, 'Tier ghi nhận: ' + r.tier,
        'Status: ' + status, 'Updated: ' + (r.updated ? new Date(r.updated).toISOString() : '—'),
        '### Dự đoán\n' + (r.prediction || '—'), '### Kết quả thực tế\n' + (r.actual || '—'),
        '### Artifact / evidence\n' + (r.artifact || '—'), '### RCA / giới hạn\n' + (r.reflection || '—'),
        '### Tiêu chí\n' + m.expected.map(x=>'- '+x).join('\n')].join('\n\n')
    }),
  ].join('\n\n') + '\n'
}
