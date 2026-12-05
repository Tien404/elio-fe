import { useAuth } from '@/services/auth-context'
import { ActionButton as Button } from '@/components/workspace/WorkspaceUI'
import { useCallback, useState } from 'react'
import { Dialog, Field, Status } from '@/components/ui'
import { Feedback, LoadState } from '@/components/workspace/WorkspaceUI'
import { services } from '@/services'
import { mustReview } from '@/services/errors'
import { useAction } from '@/services/use-action'
import { useResource } from '@/services/use-resource'
import type { GroupView } from '@/services/assessment-contracts'
export function GroupEditor({
  assignmentId,
  group,
  close,
}: {
  assignmentId: number
  group?: GroupView
  close(): void
}) {
  const teacher = useAuth().identity?.me.account.role === 'INSTRUCTOR'
  const [snapshot] = useState(group)
  const groupId = snapshot?.group.id
  const [name, setName] = useState(group?.group.name ?? ''),
    [ids, setIds] = useState(group?.group.memberStudentIds ?? []),
    action = useAction(),
    load = useCallback(
      () => (teacher ? services.assessment.candidates(assignmentId, groupId) : Promise.resolve([])),
      [assignmentId, groupId, teacher],
    ),
    result = useResource(load, `group-candidates:${assignmentId}:${groupId}`)
  const students = [
    ...new Map(
      [...(snapshot?.members ?? []), ...(result.data ?? [])].map((account) => [
        account.id,
        account,
      ]),
    ).values(),
  ]
  return (
    <Dialog title={group ? 'Edit group' : 'Create group'} close={close}>
      <Feedback action={action} review={close} />
      <LoadState {...result} retry={result.reload} />
      <GroupEditorFields
        name={name}
        ids={ids}
        students={teacher ? students : undefined}
        disabled={action.pending || result.loading}
        onName={setName}
        onIds={setIds}
      />
      <div className="actions">
        <Button icon="cancel-dark" tone="secondary" disabled={action.pending} onClick={close}>
          Cancel
        </Button>
        <Button
          icon="complete-white"
          disabled={
            action.pending ||
            result.loading ||
            !!result.error ||
            mustReview(action.error) ||
            !name.trim() ||
            (teacher && !ids.length)
          }
          onClick={() =>
            void action.run(
              () =>
                services.assessment.saveGroup(
                  assignmentId,
                  snapshot?.group.id ?? null,
                  { name, memberStudentIds: ids },
                  snapshot?.group.version,
                ),
              close,
            )
          }
        >
          Save group
        </Button>
      </div>
    </Dialog>
  )
}

export function GroupEditorFields({
  name,
  ids,
  students,
  disabled,
  onName,
  onIds,
}: {
  name: string
  ids: number[]
  students?: { id: number; displayName: string; status?: string }[]
  disabled?: boolean
  onName(name: string): void
  onIds(ids: number[]): void
}) {
  return (
    <>
      <Field
        label="Group name"
        maxLength={120}
        value={name}
        disabled={disabled}
        onChange={(e) => onName(e.target.value)}
      />
      {students && (
        <fieldset className="account-options" disabled={disabled}>
          <legend>Assigned students</legend>
          {!students.length && <Status>No eligible students are available.</Status>}
          {students.map((a) => (
            <label key={a.id}>
              <input
                type="checkbox"
                checked={ids.includes(a.id)}
                onChange={(e) =>
                  onIds(e.target.checked ? [...ids, a.id] : ids.filter((id) => id !== a.id))
                }
              />
              {a.displayName} · {a.id}
              {a.status && ` · ${a.status.toLowerCase()}`}
            </label>
          ))}
        </fieldset>
      )}
    </>
  )
}
