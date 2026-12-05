import { http, json } from './http'
import type {
  AssignmentPdfService,
  ConfirmQuiz,
  ImportKind,
  PdfImportService,
} from '@/services/pdf-import'

const path = (offeringId: number, jobId?: number) =>
  `/offerings/${offeringId}/pdf-imports${jobId === undefined ? '' : `/${jobId}`}`

function pdfApi<T>(kind: ImportKind): PdfImportService<T> {
  return {
    create(offeringId, file, key) {
      const body = new FormData()
      body.set('file', file)
      body.set('kind', kind)
      return http(path(offeringId), { method: 'POST', body, headers: { 'Idempotency-Key': key } })
    },
    get: (offeringId, jobId) => http(path(offeringId, jobId)),
    source: (offeringId, jobId) =>
      http(`${path(offeringId, jobId)}/source`, { headers: { Accept: 'application/pdf' } }),
    retry: (offeringId, job) =>
      http(`${path(offeringId, job.jobId)}/retry`, {
        method: 'POST',
        headers: { 'If-Match': `"${job.version}"` },
      }),
    confirm: (offeringId, job, key, body) =>
      http(`${path(offeringId, job.jobId)}/confirm`, {
        ...json('POST', body),
        headers: { 'If-Match': `"${job.version}"`, 'Idempotency-Key': key },
      }),
  }
}

export const apiAssignmentPdf: AssignmentPdfService = {
  ...pdfApi('ASSIGNMENT'),
  plan: (offeringId, job, bounds) =>
    http(`${path(offeringId, job.jobId)}/group-plan`, json('POST', bounds, job.version)),
}

export const apiQuizPdf = pdfApi<ConfirmQuiz>('QUIZ')
