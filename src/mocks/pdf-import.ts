import {
  PDF_MAX_BYTES,
  type AssignmentPdfService,
  type GroupPlan,
  type ConfirmQuiz,
  type ImportKind,
  type PdfImportService,
  type ImportJob,
} from '@/services/pdf-import'
import { ServiceError } from '@/services/errors'
import { saveImportedQuiz } from './quiz-service'
import { sumQuizPoints } from '@/services/quiz-points'
import { saveAssignment } from './assignment-service'
import { account, nextId, requireAcademic, version } from './policy'
import { request } from './scenarios'
import { commit, now } from './store'

const jobs = new Map<
  number,
  {
    owner: number
    offeringId: number
    file: File
    expiresAt: number
    createKey: string
    hash: string
    confirmed?: string
    job: ImportJob
    plan?: GroupPlan
  }
>()
export const resetMockAssignmentPdf = () => jobs.clear()

function entry(offeringId: number, id: number) {
  const { me } = requireAcademic(offeringId, true)
  const item = jobs.get(id)
  if (!item || item.offeringId !== offeringId || item.owner !== me.account.id)
    throw new ServiceError(404, 'PDF import was not found.')
  return item
}
function roster(offeringId: number) {
  const { store } = requireAcademic(offeringId, true)
  return store.memberships
    .filter((m) => m.offeringId === offeringId && m.status === 'ACTIVE' && m.role === 'STUDENT')
    .map((m) => account(m.account.id))
    .filter((a) => a.role === 'STUDENT' && a.status === 'ACTIVE')
    .map(({ id, displayName }) => ({ id, displayName }))
    .sort((a, b) => a.id - b.id)
}
const fingerprint = (list: ReturnType<typeof roster>) => list.map((a) => a.id).join(',')
function active(item: ReturnType<typeof entry>) {
  if (now() >= item.expiresAt) throw new ServiceError(410, 'This PDF import has expired.')
}

function create(offeringId: number, file: File, key: string, kind: ImportKind) {
  return request(async () => {
    requireAcademic(offeringId, true)
    if (file.size > PDF_MAX_BYTES) throw new ServiceError(413, 'Choose a PDF up to 10 MiB.')
    if ((await file.slice(0, 5).text()) !== '%PDF-')
      throw new ServiceError(422, 'Choose a PDF file.')
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
    ).join(',')
    const owner = requireAcademic(offeringId, true).me.account.id
    const existing = [...jobs.values()].find(
      (item) => item.owner === owner && item.offeringId === offeringId && item.createKey === key,
    )
    if (existing) {
      if (hash !== existing.hash || existing.job.kind !== kind)
        throw new ServiceError(409, 'This upload key was already used.')
      return structuredClone(existing.job)
    }
    const job: ImportJob = {
      jobId: jobs.size + 1,
      kind,
      status: 'READY',
      version: 1,
      attempts: 1,
      retryable: false,
      receipt: null,
      source: { fileName: file.name },
      issues:
        kind === 'QUIZ'
          ? [
              {
                code: 'REVIEW_REQUIRED',
                field: 'questions.2.correctAnswer',
                page: null,
                message: 'Choose the correct true/false answer.',
              },
            ]
          : [
              {
                code: 'REVIEW_REQUIRED',
                field: 'dueAt',
                page: null,
                message: 'Choose a deadline for this sample.',
              },
            ],
      preview:
        kind === 'QUIZ'
          ? quizPreview
          : {
              questions: [],
              fields: {
                title: { value: 'Sample assignment', source: null },
                instructions: {
                  value: 'Review the assignment directions before saving.',
                  source: null,
                },
                mode: { value: 'GROUP', source: null },
                maxScore: { value: 10, source: null },
                minGroupSize: { value: 1, source: null },
                maxGroupSize: { value: 4, source: null },
              },
            },
    }
    jobs.set(job.jobId, {
      owner,
      offeringId,
      file,
      job,
      createKey: key,
      hash,
      expiresAt: now() + 86_400_000,
    })
    return structuredClone(job)
  })
}

type PdfBody = ConfirmQuiz | Parameters<AssignmentPdfService['confirm']>[3]
const mockPdf: Omit<PdfImportService<PdfBody>, 'create'> = {
  get: (offeringId, id) =>
    request(() => {
      const item = entry(offeringId, id)
      if (now() >= item.expiresAt)
        return {
          ...item.job,
          status: item.job.receipt ? 'SAVED' : 'EXPIRED',
          source: null,
          preview: null,
          issues: [],
        }
      return structuredClone(item.job)
    }),
  source: (offeringId, id) =>
    request(() => {
      const item = entry(offeringId, id)
      active(item)
      return item.file
    }),
  retry: (offeringId, job) =>
    request(() => {
      const item = entry(offeringId, job.jobId)
      active(item)
      throw new ServiceError(409, 'This import cannot be retried.')
    }),
  confirm: (offeringId, job, key, body) =>
    request(() => {
      const item = entry(offeringId, job.jobId)
      const signature = JSON.stringify([key, body])
      if (item.job.receipt) {
        if (signature !== item.confirmed)
          throw new ServiceError(409, 'This import already has a draft.')
        return item.job.receipt
      }
      active(item)
      version(item.job.version, job.version)
      if (item.job.status !== 'READY') throw new ServiceError(409, 'The preview is not ready.')
      if (body.kind !== item.job.kind) throw new ServiceError(422, 'Import kind does not match.')
      const draftId =
        body.kind === 'QUIZ'
          ? saveQuizDraft(offeringId, body)
          : saveAssignmentDraft(offeringId, item.plan, body)
      item.job.receipt = { jobId: job.jobId, draftId }
      item.job.status = 'SAVED'
      item.job.version++
      item.confirmed = signature
      return item.job.receipt
    }),
}

function saveAssignmentDraft(
  offeringId: number,
  plan: GroupPlan | undefined,
  body: Parameters<AssignmentPdfService['confirm']>[3],
) {
  const { assignment, groups } = body
  if (assignment.mode === 'GROUP') {
    const current = roster(offeringId)
    if (!plan || plan.rosterFingerprint !== fingerprint(current))
      throw new ServiceError(409, 'The class roster changed. Review the updated plan.', {
        code: 'ROSTER_CHANGED',
      })
    const assigned = groups.flatMap((g) => g.memberIds).sort((a, b) => a - b)
    if (
      !plan.feasible ||
      body.rosterFingerprint !== plan.rosterFingerprint ||
      assignment.minGroupSize !== plan.minGroupSize ||
      assignment.maxGroupSize !== plan.maxGroupSize ||
      assigned.join(',') !== plan.rosterFingerprint ||
      new Set(groups.map((g) => g.name.trim().toLowerCase())).size !== groups.length ||
      groups.some(
        (g) =>
          !g.name.trim() ||
          g.name.length > 120 ||
          g.memberIds.length < plan.minGroupSize ||
          g.memberIds.length > plan.maxGroupSize,
      )
    )
      throw new ServiceError(
        422,
        'Every eligible student needs one valid group with a unique name.',
      )
  } else if (groups.length || body.rosterFingerprint !== null) {
    throw new ServiceError(422, 'Individual work cannot include groups.')
  }
  return commit(() => {
    const { assignment: saved } = saveAssignment(offeringId, null, {
      ...assignment,
      status: 'DRAFT',
      groupFormation: assignment.mode === 'GROUP' ? 'INSTRUCTOR' : 'SELF',
    })
    const { store } = requireAcademic(offeringId, true)
    const row = store.assignments.find((a) => a.id === saved.id)!
    row.minGroupSize = assignment.minGroupSize
    for (const group of groups)
      store.groups.push({
        id: nextId(store.groups),
        assignmentId: saved.id,
        name: group.name.trim(),
        memberStudentIds: group.memberIds,
        lockedAt: null,
        version: 1,
      })
    return saved.id
  })
}

function saveQuizDraft(offeringId: number, input: ConfirmQuiz) {
  if (
    !input.questions.length ||
    input.quiz.questions.length ||
    sumQuizPoints(input.questions.map((q) => q.points)) !== input.quiz.totalPoints
  )
    throw new ServiceError(422, 'Confirm the total points for the retained questions.')
  return saveImportedQuiz(
    offeringId,
    input.quiz,
    input.questions.map((q) => ({
      prompt: q.text,
      kind: q.type,
      points: q.points,
      explanation: q.explanation,
      options:
        q.type === 'TRUE_FALSE'
          ? { true: 'True', false: 'False' }
          : Object.fromEntries(q.options.map((text, i) => [String(i + 1), text])),
      correctKey: q.type === 'TRUE_FALSE' ? String(q.correctAnswer) : String(q.correctOption),
    })),
  )
}

function sample(value: unknown) {
  return { value, source: null }
}
const quizPreview: NonNullable<ImportJob['preview']> = {
  fields: { title: sample('Sample question set'), totalPoints: sample(4) },
  questions: [
    {
      text: sample('Which option is even?'),
      type: sample('SINGLE_CHOICE'),
      options: sample(['One', 'Two']),
      correctOption: sample(2),
      points: sample(2),
    },
    { text: sample('Three is an even number.'), type: sample('TRUE_FALSE'), points: sample(2) },
  ],
}

export const mockAssignmentPdf: AssignmentPdfService = {
  ...mockPdf,
  create: (offeringId, file, key) => create(offeringId, file, key, 'ASSIGNMENT'),
  plan: (offeringId, job, bounds) =>
    request(() => {
      const item = entry(offeringId, job.jobId)
      active(item)
      version(item.job.version, job.version)
      if (item.job.status !== 'READY') throw new ServiceError(409, 'The preview is not ready.')
      const current = roster(offeringId)
      const { minGroupSize: low, maxGroupSize: high } = bounds
      if (!Number.isInteger(low) || !Number.isInteger(high) || low < 1 || low > high || high > 20)
        throw new ServiceError(422, 'Enter a valid group size range.')
      const count = Math.ceil(current.length / high)
      const feasible = count > 0 && count <= Math.floor(current.length / low)
      let offset = 0
      const groups = feasible
        ? Array.from({ length: count }, (_, i) => {
            const size = Math.floor(current.length / count) + Number(i < current.length % count)
            const group = {
              name: `Group ${i + 1}`,
              memberIds: current.slice(offset, offset + size).map((a) => a.id),
            }
            offset += size
            return group
          })
        : []
      item.plan = {
        ...bounds,
        rosterFingerprint: fingerprint(current),
        roster: current,
        groups,
        feasible,
      }
      item.job.version++
      return structuredClone({ ...item.job, groupPlan: item.plan })
    }),
}

export const mockQuizPdf: PdfImportService<ConfirmQuiz> = {
  ...mockPdf,
  create: (offeringId, file, key) => create(offeringId, file, key, 'QUIZ'),
}
