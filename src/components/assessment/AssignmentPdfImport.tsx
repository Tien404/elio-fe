import { useEffect, useRef, useState } from 'react'
import { AssignmentEditor } from './AssignmentEditor'
import { GroupEditorFields } from './GroupEditor'
import { Dialog, Field, Status } from '@/components/ui'
import { ActionButton as Button, Feedback, Select } from '@/components/workspace/WorkspaceUI'
import { apiMode, assignmentPdf } from '@/services'
import type { AssignmentInput } from '@/services/assessment-contracts'
import { ServiceError, errorMessage } from '@/services/errors'
import { PDF_MAX_BYTES } from '@/services/pdf-import'
import type { ConfirmAssignment, GroupBounds, GroupPlan, ImportJob } from '@/services/pdf-import'
import { useAction } from '@/services/use-action'

const labels: Record<string, string> = {
  title: 'Title',
  instructions: 'Instructions',
  mode: 'Assignment mode',
  dueAt: 'Deadline',
  maxScore: 'Maximum score',
  minGroupSize: 'Minimum group size',
  maxGroupSize: 'Maximum group size',
}

function draft(job: ImportJob): AssignmentInput {
  const value = (field: string) => job.preview?.fields[field]?.value
  const text = (field: string) => {
    const result = value(field)
    return typeof result === 'string' ? result : ''
  }
  const number = (field: string) => {
    const result = value(field)
    return typeof result === 'number' ? result : null
  }
  return {
    title: text('title'),
    instructions: text('instructions'),
    mode: value('mode') === 'GROUP' ? 'GROUP' : 'INDIVIDUAL',
    status: 'DRAFT',
    openAt: '',
    dueAt: text('dueAt'),
    cutoffAt: '',
    maxScore: number('maxScore') ?? 0,
    minGroupSize: number('minGroupSize'),
    maxGroupSize: number('maxGroupSize'),
    weight: 0,
    topicId: null,
    fileIds: [],
    mandatory: true,
  }
}

function boundsOf(input: AssignmentInput): GroupBounds | null {
  const { minGroupSize: low, maxGroupSize: high } = input
  if (
    low == null ||
    high == null ||
    !Number.isInteger(low) ||
    !Number.isInteger(high) ||
    low < 1 ||
    low > high ||
    high > 20
  )
    return null
  return { minGroupSize: low, maxGroupSize: high }
}

export function AssignmentPdfImport({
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
  const storageKey = `elio:assignment-import:${apiMode}:${actorId}:${offeringId}`
  const [job, setJob] = useState<ImportJob | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [plan, setPlan] = useState<GroupPlan | null>(null)
  const [selected, setSelected] = useState(0)
  const [notice, setNotice] = useState('')
  const [pollError, setPollError] = useState('')
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const uploadKey = useRef(crypto.randomUUID())
  const confirming = useRef(false)
  const action = useAction()
  const planAction = useAction()
  const pendingJob = job?.status === 'QUEUED' || job?.status === 'PROCESSING'
  const jobId = job?.jobId

  useEffect(() => {
    const id = Number(sessionStorage.getItem(storageKey))
    if (!id) return
    let cancelled = false
    void assignmentPdf
      .get(offeringId, id)
      .then((result) => {
        if (!cancelled) setJob(result)
      })
      .catch((error: unknown) => {
        if (!cancelled && error instanceof ServiceError && error.status === 404)
          sessionStorage.removeItem(storageKey)
      })
    return () => {
      cancelled = true
    }
  }, [offeringId, storageKey])

  useEffect(() => {
    if (!pendingJob || !jobId || pollError) return
    let cancelled = false
    let timer: number
    async function poll() {
      try {
        const next = await assignmentPdf.get(offeringId, jobId!)
        if (cancelled) return
        setJob(next)
        if (next.status === 'QUEUED' || next.status === 'PROCESSING')
          timer = window.setTimeout(poll, 1500)
      } catch (error) {
        if (!cancelled) setPollError(errorMessage(error))
      }
    }
    timer = window.setTimeout(poll, 800)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [jobId, offeringId, pendingJob, pollError])

  function accept(next: ImportJob) {
    sessionStorage.setItem(storageKey, String(next.jobId))
    setJob(next)
    setPollError('')
  }

  async function calculate(input: AssignmentInput, current: ImportJob) {
    const bounds = boundsOf(input)
    if (!bounds) throw new ServiceError(422, 'Enter a minimum and maximum group size from 1 to 20.')
    const next = await assignmentPdf.plan(offeringId, current, bounds)
    setJob(next)
    setPlan(next.groupPlan)
    setSelected(0)
    return next
  }

  function matchingPlan(input: AssignmentInput) {
    const bounds = boundsOf(input)
    return bounds &&
      plan &&
      bounds.minGroupSize === plan.minGroupSize &&
      bounds.maxGroupSize === plan.maxGroupSize
      ? plan
      : null
  }

  function canSave(input: AssignmentInput) {
    const dates = [input.openAt, input.dueAt, input.cutoffAt].map(Date.parse)
    if (
      !input.title.trim() ||
      !Number.isFinite(input.maxScore) ||
      input.maxScore <= 0 ||
      dates.some((date) => !Number.isFinite(date)) ||
      dates[0] > dates[1] ||
      dates[1] > dates[2] ||
      planAction.pending ||
      saving
    )
      return false
    if (input.mode === 'INDIVIDUAL') return true
    const current = matchingPlan(input)
    if (!current?.feasible) return false
    const ids = current.groups.flatMap((group) => group.memberIds).sort((a, b) => a - b)
    return (
      ids.join(',') === current.roster.map((member) => member.id).join(',') &&
      current.groups.every(
        (group) =>
          group.name.trim() &&
          group.memberIds.length >= current.minGroupSize &&
          group.memberIds.length <= current.maxGroupSize,
      ) &&
      new Set(current.groups.map((group) => group.name.trim().toLowerCase())).size ===
        current.groups.length
    )
  }

  async function confirm(input: AssignmentInput) {
    if (confirming.current || !job || !canSave(input))
      throw new ServiceError(409, 'Finish reviewing the draft before saving.')
    confirming.current = true
    setSaving(true)
    setNotice('')
    const currentPlan = input.mode === 'GROUP' ? matchingPlan(input) : null
    const body: ConfirmAssignment = {
      kind: 'ASSIGNMENT',
      assignment: {
        ...input,
        status: 'DRAFT',
        groupFormation: currentPlan ? 'INSTRUCTOR' : 'SELF',
        minGroupSize: currentPlan?.minGroupSize ?? null,
        maxGroupSize: currentPlan?.maxGroupSize ?? null,
      },
      rosterFingerprint: currentPlan?.rosterFingerprint ?? null,
      groups: currentPlan?.groups ?? [],
    }
    try {
      const receipt = await assignmentPdf.confirm(
        offeringId,
        job,
        `assignment-import-${job.jobId}`,
        body,
      )
      return receipt.draftId
    } catch (error) {
      if (error instanceof ServiceError && error.fields.code === 'ROSTER_CHANGED') {
        setPlan(null)
        setNotice('The class roster changed. Review the updated group plan before saving again.')
        const latest = await assignmentPdf.get(offeringId, job.jobId)
        await calculate(input, latest)
      } else if (
        error instanceof ServiceError &&
        (error.status === 0 || error.fields.code === 'IMPORT_CONFIRM_CONFLICT')
      ) {
        const latest = await assignmentPdf.get(offeringId, job.jobId)
        if (latest.receipt) return latest.receipt.draftId
        setJob(latest)
      }
      throw error
    } finally {
      confirming.current = false
      setSaving(false)
    }
  }

  async function download(current: ImportJob) {
    setReading(true)
    try {
      await action.run(
        () => assignmentPdf.source(offeringId, current.jobId),
        (blob) => {
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = current.source?.fileName ?? 'assignment.pdf'
          link.click()
          window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        },
      )
    } finally {
      setReading(false)
    }
  }

  function reviewGroups(input: AssignmentInput) {
    const current = matchingPlan(input),
      group = current?.groups[selected]
    const placed = new Set(current?.groups.flatMap((item) => item.memberIds))
    return (
      <section aria-label="Group plan">
        <h3>Group plan</h3>
        <Button
          tone="secondary"
          disabled={!boundsOf(input) || planAction.pending || saving}
          onClick={() => {
            setNotice('')
            void planAction.run(() => calculate(input, job!))
          }}
        >
          {planAction.pending ? 'Calculating…' : 'Calculate groups'}
        </Button>
        <Feedback action={planAction} />
        {current && (
          <p>
            {current.roster.length} eligible students · {current.groups.length} groups
          </p>
        )}
        {current && !current.feasible && (
          <Status error>
            {current.roster.length
              ? `A class of ${current.roster.length} cannot be divided into groups of ${current.minGroupSize}–${current.maxGroupSize}. Change the range.`
              : 'There are no eligible students in this course section.'}
          </Status>
        )}
        {current?.feasible && (
          <>
            <p>
              {current.roster.length - placed.size} unassigned. Selecting a student moves them to
              this group.
            </p>
            <Select
              label="Group to edit"
              value={selected}
              disabled={saving}
              onChange={(event) => setSelected(Number(event.target.value))}
            >
              {current.groups.map((item, index) => (
                <option key={index} value={index}>
                  {item.name || `Group ${index + 1}`} · {item.memberIds.length} students
                </option>
              ))}
            </Select>
            {group && (
              <GroupEditorFields
                name={group.name}
                ids={group.memberIds}
                students={current.roster}
                disabled={saving}
                onName={(name) =>
                  setPlan({
                    ...current,
                    groups: current.groups.map((item, i) =>
                      i === selected ? { ...item, name } : item,
                    ),
                  })
                }
                onIds={(memberIds) =>
                  setPlan({
                    ...current,
                    groups: current.groups.map((item, i) => ({
                      ...item,
                      memberIds:
                        i === selected
                          ? memberIds
                          : item.memberIds.filter((id) => !memberIds.includes(id)),
                    })),
                  })
                }
              />
            )}
          </>
        )}
      </section>
    )
  }

  function chooseAnother() {
    sessionStorage.removeItem(storageKey)
    setJob(null)
    setPlan(null)
    setFile(null)
    setNotice('')
    uploadKey.current = crypto.randomUUID()
    action.clear()
    planAction.clear()
  }

  function finish(id: number) {
    sessionStorage.removeItem(storageKey)
    saved(id)
  }

  if (job?.status === 'READY' && job.preview) {
    return (
      <AssignmentEditor
        offeringId={offeringId}
        close={() => {
          if (!saving) close()
        }}
        saved={finish}
        importReview={{
          initial: draft(job),
          confirmMode: !job.preview.fields.mode?.value,
          canSave,
          confirm,
          groups: reviewGroups,
          evidence: (
            <>
              <p>
                Review the extracted fields before saving. Times entered below use Vietnam time
                (UTC+7).
              </p>
              {!apiMode && (
                <Status>Mock preview uses sample data. It does not read the selected PDF.</Status>
              )}
              {notice && <Status>{notice}</Status>}
              <Feedback action={action} />
              {job.source && (
                <Button
                  tone="secondary"
                  disabled={reading || saving}
                  onClick={() => void download(job)}
                >
                  {reading ? 'Downloading…' : 'Download source PDF'}
                </Button>
              )}
              <Button
                tone="secondary"
                disabled={saving || planAction.pending || reading}
                onClick={chooseAnother}
              >
                Choose another PDF
              </Button>
              <details>
                <summary>Extracted fields and sources</summary>
                <dl>
                  {Object.entries(job.preview.fields).map(([key, field]) => (
                    <div key={key} className="material-body">
                      <dt>
                        <strong>{labels[key] ?? key}</strong>
                      </dt>
                      <dd>
                        {field.value == null ? 'Needs review' : String(field.value)}
                        {field.source && (
                          <small>
                            {' '}
                            · Page {field.source.page} · {field.source.excerpt}
                          </small>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
              {!!job.issues.length && (
                <ul>
                  {job.issues.map((issue, index) => (
                    <li key={index}>
                      {issue.field && `${labels[issue.field] ?? issue.field}: `}
                      {issue.message}
                      {issue.page ? ` (Page ${issue.page})` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ),
        }}
      />
    )
  }

  return (
    <Dialog
      title="Import assignment PDF"
      close={() => {
        if (!action.pending) close()
      }}
    >
      <Feedback action={action} />
      {!job && (
        <>
          <p>Choose a PDF with selectable text, up to 10 MiB and 30 pages.</p>
          <Field
            label="Assignment PDF"
            type="file"
            accept=".pdf,application/pdf"
            disabled={action.pending}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null)
              action.clear()
              uploadKey.current = crypto.randomUUID()
            }}
          />
          {file && file.size > PDF_MAX_BYTES && (
            <Status error>The PDF exceeds the 10 MiB limit.</Status>
          )}
          <Button
            disabled={!file || file.size > PDF_MAX_BYTES || action.pending}
            onClick={() => {
              if (file)
                void action.run(
                  () => assignmentPdf.create(offeringId, file, uploadKey.current),
                  accept,
                )
            }}
          >
            {action.pending ? 'Uploading…' : 'Upload PDF'}
          </Button>
        </>
      )}
      {pendingJob && (
        <Status>
          {job?.status === 'QUEUED' ? 'Waiting for the PDF worker…' : 'Reading the PDF…'}
        </Status>
      )}
      {pendingJob && pollError && (
        <>
          <Status error>{pollError}</Status>
          <Button tone="secondary" onClick={() => setPollError('')}>
            Retry status check
          </Button>
        </>
      )}
      {job?.status === 'FAILED' && (
        <>
          <Status error>{job.issues[0]?.message ?? 'The PDF could not be processed.'}</Status>
          {job.retryable && (
            <Button
              disabled={action.pending}
              onClick={() => void action.run(() => assignmentPdf.retry(offeringId, job), accept)}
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
      {job && !pendingJob && !job.receipt && (
        <Button tone="secondary" disabled={action.pending} onClick={chooseAnother}>
          Choose another PDF
        </Button>
      )}
    </Dialog>
  )
}
