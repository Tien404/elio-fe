import { useEffect, useRef, useState } from 'react'
import { Dialog, Field, Status } from '@/components/ui'
import { ActionButton as Button, Feedback } from '@/components/workspace/WorkspaceUI'
import { QuizEditor } from './QuizEditor'
import { QuestionEditor } from './QuestionEditor'
import { apiMode, quizPdf } from '@/services'
import { ServiceError } from '@/services/errors'
import { PDF_MAX_BYTES } from '@/services/pdf-import'
import type { ConfirmQuizQuestion, ImportField, ImportJob } from '@/services/pdf-import'
import type { QuestionInput, QuizInput } from '@/services/quiz-contracts'
import { useAction } from '@/services/use-action'

function questionFrom(fields: Record<string, ImportField>): {
  supported: boolean
  input: QuestionInput
} {
  const value = (key: string) => fields[key]?.value
  const kind = value('type')
  const single = kind === 'SINGLE_CHOICE'
  const boolean = kind === 'TRUE_FALSE'
  const choices = value('options')
  const options = Array.isArray(choices) ? choices.map(String) : []
  const answer = value('correctAnswer'),
    choice = value('correctOption'),
    points = value('points')
  return {
    supported: single || boolean,
    input: {
      prompt: typeof fields.text?.value === 'string' ? fields.text.value : '',
      kind: boolean ? 'TRUE_FALSE' : 'SINGLE_CHOICE',
      options: boolean
        ? { '1': 'True', '2': 'False' }
        : Object.fromEntries(
            Array.from({ length: Math.max(options.length, 2) }, (_, i) => [
              String(i + 1),
              options[i] ?? '',
            ]),
          ),
      correctKey:
        boolean && typeof answer === 'boolean'
          ? answer
            ? '1'
            : '2'
          : single && typeof choice === 'number'
            ? String(choice)
            : '',
      points: typeof points === 'number' ? points : 0,
      explanation: null,
    },
  }
}

function cents(points: number, max: number) {
  const value = Math.round(points * 100)
  return points > 0 && points <= max && value / 100 === points ? value : 0
}

function toQuestion(row: ReturnType<typeof questionFrom>): ConfirmQuizQuestion | null {
  const q = row.input
  if (!row.supported || !q.prompt.trim() || !cents(q.points, 999.99)) return null
  const common = { text: q.prompt.trim(), points: q.points, explanation: q.explanation }
  if (q.kind === 'TRUE_FALSE')
    return ['1', '2'].includes(q.correctKey)
      ? { ...common, type: q.kind, correctAnswer: q.correctKey === '1' }
      : null
  const keys = Object.keys(q.options),
    options = Object.values(q.options).map((text) => text.trim())
  const selected = keys.indexOf(q.correctKey)
  if (
    options.length < 2 ||
    options.length > 8 ||
    selected < 0 ||
    options.some((text) => !text || text.length > 1000) ||
    new Set(options.map((text) => text.toLowerCase())).size !== options.length
  )
    return null
  return { ...common, type: q.kind, options, correctOption: selected + 1 }
}

function QuizImportReview({
  offeringId,
  job,
  close,
  saved,
  chooseAnother,
}: {
  offeringId: number
  job: ImportJob
  close(): void
  saved(id: number): void
  chooseAnother(): void
}) {
  const preview = job.preview!
  const [rows, setRows] = useState(() =>
    preview.questions.map((fields, i) => ({
      ...questionFrom(fields),
      fields,
      number: i + 1,
    })),
  )
  const [editing, setEditing] = useState<number | null>(null)
  const [total, setTotal] = useState('')
  const confirmInFlight = useRef(false)
  const download = useAction()
  const active = rows.find((row) => row.number === editing)
  const questions = rows.map(toQuestion)
  const sum = rows.reduce((points, row) => points + cents(row.input.points, 999.99), 0)
  const stated = preview.fields.totalPoints?.value
  const complete =
    questions.length > 0 &&
    questions.every((question) => question !== null) &&
    cents(Number(total), 9999.99) === sum

  async function confirm(input: QuizInput) {
    if (confirmInFlight.current) throw new ServiceError(409, 'The quiz draft is being saved.')
    confirmInFlight.current = true
    try {
      const result = await quizPdf.confirm(offeringId, job, `quiz-import-${job.jobId}`, {
        kind: 'QUIZ',
        quiz: { ...input, totalPoints: Number(total) },
        questions: questions.flatMap((q) => (q ? [q] : [])),
      })
      return result.draftId
    } catch (error) {
      if (
        error instanceof ServiceError &&
        (error.status === 0 ||
          error.status === 412 ||
          error.fields.code === 'IMPORT_CONFIRM_CONFLICT')
      ) {
        const latest = await quizPdf.get(offeringId, job.jobId)
        if (latest.receipt) return latest.receipt.draftId
      }
      throw error
    } finally {
      confirmInFlight.current = false
    }
  }

  const fields = (
    <>
      <h3>Review questions</h3>
      {!apiMode && (
        <Status>Mock preview uses sample data. It does not read the selected PDF.</Status>
      )}
      <div className="actions">
        {job.source && (
          <Button
            tone="secondary"
            disabled={download.pending}
            onClick={() =>
              void download.run(
                () => quizPdf.source(offeringId, job.jobId),
                (blob) => {
                  const url = URL.createObjectURL(blob),
                    link = document.createElement('a')
                  link.href = url
                  link.download = job.source?.fileName ?? 'quiz.pdf'
                  link.click()
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
                },
              )
            }
          >
            Download source PDF
          </Button>
        )}
        <Button tone="secondary" onClick={chooseAnother}>
          Choose another PDF
        </Button>
      </div>
      <Feedback action={download} />
      {job.issues
        .filter((issue) => !issue.field?.startsWith('questions.'))
        .map((issue, i) => (
          <p key={i}>
            {issue.page ? `Page ${issue.page} · ` : ''}
            {issue.message}
          </p>
        ))}
      {rows.length === 0 && (
        <Status error>Keep at least one supported question to save a draft.</Status>
      )}
      <ol className="quiz-selected">
        {rows.map((row) => {
          const issues = job.issues.filter((issue) =>
            issue.field?.startsWith(`questions.${row.number}.`),
          )
          const source = row.fields.text?.source
          return (
            <li key={row.number}>
              <h4>
                Question {row.number}
                {source ? ` · Page ${source.page}` : ''}
              </h4>
              <p>{row.input.prompt || 'Question content missing'}</p>
              {row.supported && (
                <ul>
                  {Object.entries(row.input.options).map(([key, option]) => (
                    <li key={key}>
                      {option || 'Missing choice'}
                      {key === row.input.correctKey ? ' · Correct' : ''}
                    </li>
                  ))}
                </ul>
              )}
              <p>{row.input.points ? `${row.input.points} points` : 'Points missing'}</p>
              {!toQuestion(row) && (
                <Status error>
                  {row.supported
                    ? 'Review the content, choices, correct answer and points.'
                    : 'Unsupported or unclear type. Edit as a supported type or remove this question.'}
                </Status>
              )}
              <details>
                <summary>PDF sources and extraction issues</summary>
                <ul>
                  {Object.entries(row.fields).flatMap(([field, value]) =>
                    value.source
                      ? [
                          <li key={field}>
                            Page {value.source.page} · {value.source.excerpt}
                          </li>,
                        ]
                      : [],
                  )}
                  {issues.map((issue, i) => (
                    <li key={i}>{issue.message}</li>
                  ))}
                </ul>
              </details>
              <div className="actions">
                <Button
                  tone="secondary"
                  aria-label={`Edit question ${row.number}`}
                  onClick={() => setEditing(row.number)}
                >
                  Edit question
                </Button>
                <Button
                  tone="secondary"
                  aria-label={`Remove question ${row.number}`}
                  onClick={() => setRows((old) => old.filter((item) => item.number !== row.number))}
                >
                  Remove question
                </Button>
              </div>
            </li>
          )
        })}
      </ol>
      <div className="quiz-scoring-summary">
        <p aria-live="polite">
          Calculated total: {sum / 100} points.
          {typeof stated === 'number' &&
            ` PDF total: ${stated}. Difference (calculated − PDF): ${(sum - Math.round(stated * 100)) / 100}.`}
        </p>
        <Field
          label="Confirmed total points"
          type="number"
          min="0.01"
          max="9999.99"
          step="0.01"
          value={total}
          onChange={(event) => setTotal(event.target.value)}
        />
        {total && cents(Number(total), 9999.99) !== sum && (
          <Status error>The confirmed total must match the calculated total.</Status>
        )}
      </div>
    </>
  )
  return (
    <>
      <QuizEditor
        offeringId={offeringId}
        close={() => {
          if (!confirmInFlight.current) close()
        }}
        saved={saved}
        importReview={{
          title: typeof preview.fields.title?.value === 'string' ? preview.fields.title.value : '',
          complete,
          fields,
          confirm,
        }}
      />
      {active && (
        <QuestionEditor
          key={active.number}
          offeringId={offeringId}
          close={() => setEditing(null)}
          review={{
            input: active.input,
            needsType: !active.supported,
            apply(input) {
              setRows((old) =>
                old.map((row) =>
                  row.number === active.number ? { ...row, input, supported: true } : row,
                ),
              )
              setEditing(null)
            },
          }}
        />
      )}
    </>
  )
}

export function QuizPdfImport({
  offeringId,
  actorId,
  close,
  saved,
}: {
  offeringId: number
  actorId: number
  close(): void
  saved(id: number): void
}) {
  const storage = `elio:quiz-import:${apiMode}:${actorId}:${offeringId}`
  const [job, setJob] = useState<ImportJob | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [checkStatus, setCheckStatus] = useState(0)
  const [pollError, setPollError] = useState('')
  const key = useRef(crypto.randomUUID())
  const action = useAction()
  const id = job?.jobId ?? Number(sessionStorage.getItem(storage))
  const status = job?.status
  const pending = status === 'QUEUED' || status === 'PROCESSING'
  useEffect(() => {
    if (!id || (status && !pending)) return
    let cancelled = false
    let timer: number
    async function load() {
      try {
        const latest = await quizPdf.get(offeringId, id)
        if (cancelled) return
        setJob(latest)
        setPollError('')
        if (latest.status === 'QUEUED' || latest.status === 'PROCESSING')
          timer = window.setTimeout(load, 1200)
      } catch (error) {
        if (cancelled) return
        if (error instanceof ServiceError && error.status === 404) {
          sessionStorage.removeItem(storage)
          setJob(null)
        }
        setPollError(error instanceof Error ? error.message : 'Cannot read import status.')
      }
    }
    void load()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [id, offeringId, storage, checkStatus, pending, status])
  function accept(next: ImportJob) {
    sessionStorage.setItem(storage, String(next.jobId))
    setJob(next)
  }
  function finish(draftId: number) {
    sessionStorage.removeItem(storage)
    saved(draftId)
  }
  function chooseAnother() {
    sessionStorage.removeItem(storage)
    setJob(null)
    setFile(null)
    setPollError('')
    key.current = crypto.randomUUID()
    action.clear()
  }
  if (job?.status === 'READY' && job.preview)
    return (
      <QuizImportReview
        offeringId={offeringId}
        job={job}
        close={close}
        saved={finish}
        chooseAnother={chooseAnother}
      />
    )
  return (
    <Dialog
      title="Import quiz PDF"
      close={() => {
        if (!action.pending) close()
      }}
    >
      <Feedback action={action} />
      {pollError && (
        <>
          <Status error>{pollError}</Status>
          <Button tone="secondary" onClick={() => setCheckStatus((n) => n + 1)}>
            Retry status check
          </Button>
        </>
      )}
      {!job && !id && (
        <>
          <p>Choose a PDF with selectable text, up to 10 MiB and 30 pages.</p>
          <Field
            label="Quiz PDF"
            type="file"
            accept=".pdf,application/pdf"
            disabled={action.pending}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null)
              key.current = crypto.randomUUID()
              action.clear()
            }}
          />
          {file && file.size > PDF_MAX_BYTES && (
            <Status error>The PDF exceeds the 10 MiB limit.</Status>
          )}
          <Button
            disabled={!file || file.size > PDF_MAX_BYTES || action.pending}
            onClick={() => {
              if (file) void action.run(() => quizPdf.create(offeringId, file, key.current), accept)
            }}
          >
            {action.pending ? 'Uploading…' : 'Upload PDF'}
          </Button>
        </>
      )}
      {(pending || (!job && !!id)) && !pollError && (
        <Status>
          {job?.status === 'QUEUED' ? 'Waiting for the PDF worker…' : 'Reading the import…'}
        </Status>
      )}
      {job?.status === 'FAILED' && (
        <>
          <Status error>{job.issues[0]?.message ?? 'The PDF could not be processed.'}</Status>
          {job.retryable && (
            <Button
              disabled={action.pending}
              onClick={() => void action.run(() => quizPdf.retry(offeringId, job), accept)}
            >
              Retry extraction
            </Button>
          )}
        </>
      )}
      {job?.status === 'EXPIRED' && <Status error>This PDF import has expired.</Status>}
      {job?.receipt && (
        <Button onClick={() => finish(job.receipt!.draftId)}>Open saved draft</Button>
      )}
      {((job && !pending && !job.receipt) || (!!id && !!pollError)) && (
        <Button tone="secondary" disabled={action.pending} onClick={chooseAnother}>
          Choose another PDF
        </Button>
      )}
    </Dialog>
  )
}
