import type { QuizInput } from './quiz-contracts'
import type { AssignmentInput } from './assessment-contracts'

export type ImportKind = 'ASSIGNMENT' | 'QUIZ'

export const PDF_MAX_BYTES = 10 * 1024 * 1024

export interface ImportField {
  value: unknown
  source: { page: number; excerpt: string } | null
}
export interface PlannedGroup {
  name: string
  memberIds: number[]
}
export interface GroupBounds {
  minGroupSize: number
  maxGroupSize: number
}
export interface GroupPlan extends GroupBounds {
  rosterFingerprint: string
  roster: { id: number; displayName: string }[]
  groups: PlannedGroup[]
  feasible: boolean
}
export interface ImportReceipt {
  jobId: number
  draftId: number
}
export interface ImportJob {
  jobId: number
  kind: ImportKind
  status: 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED' | 'EXPIRED' | 'SAVED'
  version: number
  attempts: number
  retryable: boolean
  source: { fileName: string } | null
  preview: { fields: Record<string, ImportField>; questions: Record<string, ImportField>[] } | null
  issues: { code: string; message: string; field: string | null; page: number | null }[]
  receipt: ImportReceipt | null
}
export interface ConfirmAssignment {
  kind: 'ASSIGNMENT'
  assignment: AssignmentInput & { minGroupSize?: number | null }
  rosterFingerprint: string | null
  groups: PlannedGroup[]
}
interface QuestionContent {
  text: string
  points: number
  explanation: string | null
}
export type ConfirmQuizQuestion = QuestionContent &
  (
    | { type: 'SINGLE_CHOICE'; options: string[]; correctOption: number }
    | { type: 'TRUE_FALSE'; correctAnswer: boolean }
  )
export interface ConfirmQuiz {
  kind: 'QUIZ'
  quiz: QuizInput & { totalPoints: number }
  questions: ConfirmQuizQuestion[]
}

export interface PdfImportService<T> {
  create(offeringId: number, file: File, key: string): Promise<ImportJob>
  get(offeringId: number, jobId: number): Promise<ImportJob>
  source(offeringId: number, jobId: number): Promise<Blob>
  retry(offeringId: number, job: ImportJob): Promise<ImportJob>
  confirm(offeringId: number, job: ImportJob, key: string, body: T): Promise<ImportReceipt>
}

export interface AssignmentPdfService extends PdfImportService<ConfirmAssignment> {
  plan(
    offeringId: number,
    job: ImportJob,
    bounds: GroupBounds,
  ): Promise<ImportJob & { groupPlan: GroupPlan }>
}
