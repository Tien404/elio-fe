import { useState } from 'react'
import { Dialog, Field } from '@/components/ui'
import {
  ActionButton as Button,
  Feedback,
  Select,
  TextArea,
} from '@/components/workspace/WorkspaceUI'
import { services } from '@/services'
import { mustReview } from '@/services/errors'
import { useAction } from '@/services/use-action'
import { quizOptionLabel } from '@/services/quiz-status'
import type { QuestionInput, QuestionItem } from '@/services/quiz-contracts'
export function QuestionEditor({
  offeringId,
  question,
  review,
  close,
}: {
  offeringId: number
  question?: QuestionItem
  review?: {
    input: QuestionInput
    needsType: boolean
    apply(input: QuestionInput): void
  }
  close(): void
}) {
  const [snapshot, setSnapshot] = useState(question),
    [input, setInput] = useState<QuestionInput>(
      review?.input ??
        question ?? {
          prompt: '',
          kind: 'SINGLE_CHOICE',
          options: { '1': '', '2': '', '3': '', '4': '' },
          correctKey: '1',
          points: 1,
          explanation: null,
        },
    ),
    [typeSelected, setTypeSelected] = useState(!review?.needsType),
    action = useAction()
  function field<K extends keyof QuestionInput>(key: K, value: QuestionInput[K]) {
    setInput((v) => ({ ...v, [key]: value }))
  }
  function kind(value: QuestionInput['kind']) {
    const options: Record<string, string> =
      value === 'TRUE_FALSE'
        ? { '1': 'True', '2': 'False' }
        : { '1': '', '2': '', '3': '', '4': '' }
    setTypeSelected(true)
    setInput((v) => ({
      ...v,
      kind: value,
      options,
      correctKey: review ? '' : '1',
    }))
  }
  function add() {
    const key = Array.from({ length: 8 }, (_, i) => String(i + 1)).find(
      (k) => !Object.hasOwn(input.options, k),
    )
    if (key) field('options', { ...input.options, [key]: '' })
  }
  return (
    <Dialog
      wide
      title={input.kind === 'TRUE_FALSE' ? 'True-False question' : 'Question editor'}
      icon={question ? 'edit' : 'question-bank'}
      close={close}
    >
      <Feedback
        action={action}
        review={
          snapshot
            ? () =>
                void action.run(
                  () => services.quiz.question(snapshot.id),
                  (fresh) => {
                    setSnapshot(fresh)
                    setInput(fresh)
                  },
                )
            : undefined
        }
      />
      <fieldset disabled={action.pending}>
        <Select
          label="Question type"
          value={typeSelected ? input.kind : ''}
          onChange={(e) => kind(e.target.value as QuestionInput['kind'])}
        >
          {!typeSelected && <option value="">Select a supported question type</option>}
          <option value="SINGLE_CHOICE">Multiple choice · One correct</option>
          <option value="TRUE_FALSE">True / False</option>
        </Select>
        <TextArea
          label="Question content"
          maxLength={5000}
          value={input.prompt}
          onChange={(e) => field('prompt', e.target.value)}
        />
        <div className="quiz-options-editor">
          {Object.entries(input.options).map(([key, value]) => (
            <div key={key}>
              <Field
                label={`Choice ${quizOptionLabel(key)}`}
                maxLength={review ? 1000 : 2000}
                readOnly={!!review && input.kind === 'TRUE_FALSE'}
                value={value}
                onChange={(e) => field('options', { ...input.options, [key]: e.target.value })}
              />
              {input.kind === 'SINGLE_CHOICE' && Object.keys(input.options).length > 2 && (
                <Button
                  tone="secondary"
                  aria-label={`Remove choice ${quizOptionLabel(key)}`}
                  onClick={() => {
                    const next = { ...input.options }
                    delete next[key]
                    setInput((v) => ({
                      ...v,
                      options: next,
                      correctKey: key === v.correctKey ? '' : v.correctKey,
                    }))
                  }}
                >
                  Remove
                </Button>
              )}
            </div>
          ))}
        </div>
        {input.kind === 'SINGLE_CHOICE' && (
          <div className="quiz-add-option">
            <Button
              icon="add"
              tone="secondary"
              disabled={Object.keys(input.options).length >= (review ? 8 : 20)}
              onClick={add}
            >
              Add option
            </Button>
          </div>
        )}
        <Select
          label="Correct answer · exactly one"
          value={input.correctKey}
          onChange={(e) => field('correctKey', e.target.value)}
        >
          {!Object.hasOwn(input.options, input.correctKey) && (
            <option value="">Select a valid answer</option>
          )}
          {Object.entries(input.options).map(([key, text]) => (
            <option key={key} value={key}>
              {input.kind === 'TRUE_FALSE' && text
                ? `${quizOptionLabel(key)} · ${text}`
                : quizOptionLabel(key)}
            </option>
          ))}
        </Select>
        <Field
          label="Question score"
          type="number"
          min="0.01"
          step="0.01"
          value={review && !input.points ? '' : input.points}
          onChange={(e) => field('points', Number(e.target.value))}
        />
        <TextArea
          label="Explanation (shown only after result release)"
          maxLength={review ? 5000 : 10000}
          value={input.explanation ?? ''}
          onChange={(e) => field('explanation', e.target.value || null)}
        />
      </fieldset>
      {/* <Status>Bank edits never change a published quiz copy.</Status> */}
      <div className="actions">
        <Button icon="cancel-dark" tone="secondary" disabled={action.pending} onClick={close}>
          Cancel
        </Button>
        <Button
          icon="quiz-save-white"
          disabled={action.pending || mustReview(action.error) || !typeSelected}
          onClick={() => {
            if (review) {
              review.apply(input)
              return
            }
            void action.run(
              () =>
                services.quiz.saveQuestion(
                  offeringId,
                  snapshot?.id ?? null,
                  input,
                  snapshot?.version,
                ),
              close,
            )
          }}
        >
          {review ? 'Apply changes' : 'Save question'}
        </Button>
      </div>
    </Dialog>
  )
}
