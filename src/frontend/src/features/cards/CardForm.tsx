import { useState, type FormEvent } from 'react'
import { isSequentialTaskTransition, taskTomorrow, type TaskCard, type TaskDraft, type TaskList } from '../boards/task-data'
import type { WorkspaceMember } from '../workspaces/api/workspaces.api'

type Props = {
  card?: TaskCard
  lists: TaskList[]
  preferredListId: string
  people: string[]
  workflow?: {
    members: WorkspaceMember[]
    userId: string
    canManage: boolean
  }
  onSave: (card: TaskDraft) => void
  onClose: () => void
}

export function CardForm({ card, lists, preferredListId, people, workflow, onSave, onClose }: Props) {
  const [error, setError] = useState('')
  const tomorrow = workflow ? taskTomorrow() : undefined
  const defaultList = workflow
    ? lists.find((list) => list.status !== 'done')
    : lists.find((list) => list.id === preferredListId) ?? lists[0]
  const [selectedListId, setSelectedListId] = useState(card?.listId ?? defaultList?.id ?? '')
  const [transitionNote, setTransitionNote] = useState('')
  const changingStatus = Boolean(workflow && card && card.listId !== selectedListId)
  const allowedLists = !workflow ? lists : card
    ? lists.filter((list) => list.id === card.listId || isSequentialTaskTransition(lists, card.listId, list.id))
    : lists.filter((list) => list.id === defaultList?.id)
  const canChangeStatus = !workflow || !card ||
    Boolean(card.memberIds?.length && (workflow.canManage || card.memberIds.includes(workflow.userId)))

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const values = new FormData(event.currentTarget)
    const title = String(values.get('title') ?? '').trim()
    if (!title) return
    const dueDate = String(values.get('dueDate') ?? '')
    if (tomorrow && dueDate !== card?.dueDate && (!dueDate || dueDate < tomorrow)) {
      setError('Hạn chót phải sau ngày hiện tại.')
      return
    }
    const listId = workflow && !card
      ? defaultList?.id ?? ''
      : String(values.get('listId') ?? card?.listId ?? '')
    if (!listId) return
    if (workflow && card && card.listId !== listId &&
      !isSequentialTaskTransition(lists, card.listId, listId)) {
      setError('Chỉ được chuyển công việc sang trạng thái liền kề.')
      return
    }

    if (workflow && card && card.listId !== listId && !transitionNote.trim()) {
      setError('Vui lòng nhập ghi chú chuyển trạng thái.')
      return
    }

    onSave({
      id: card?.id ?? crypto.randomUUID(),
      listId,
      title,
      description: String(values.get('description') ?? '').trim(),
      dueDate,
      assignee: String(values.get('assignee') ?? ''),
      transitionNote: changingStatus && canChangeStatus ? transitionNote.trim() : undefined,
      expectedListId: workflow && card ? card.listId : undefined,
      assigneeIds: workflow && !card
        ? workflow.canManage ? values.getAll('assigneeIds').map(String) : [workflow.userId]
        : undefined,
    })
  }

  return (
    <form className="task-card-form" onSubmit={handleSubmit}>
      {error && <p role="alert" className="task-empty">{error}</p>}
      <label className="task-field">
        Tiêu đề
        <input name="title" defaultValue={card?.title} required />
      </label>
      <label className="task-field">
        Mô tả
        <textarea name="description" defaultValue={card?.description} rows={3} />
      </label>
      <div className="task-form-row">
        <label className="task-field">
          Trạng thái
          <select name="listId" value={workflow && !canChangeStatus ? card?.listId ?? selectedListId : selectedListId}
            onChange={(event) => setSelectedListId(event.target.value)} required
            disabled={Boolean(workflow && (!card || !canChangeStatus))}>
            {allowedLists.map((list) => (
              <option key={list.id} value={list.id}>{list.name}</option>
            ))}
          </select>
        </label>
        <label className="task-field">
          Hạn chót
          <input name="dueDate" type="date" defaultValue={card?.dueDate}
            min={tomorrow && (!card?.dueDate || card.dueDate >= tomorrow) ? tomorrow : undefined}
            required={Boolean(workflow && (!card || card.dueDate))} />
        </label>
        {people.length > 0 && <label className="task-field">
          Người phụ trách
          <select name="assignee" defaultValue={card?.assignee ?? ''}>
            <option value="">Chưa gán</option>
            {people.map((person) => (
              <option key={person} value={person}>{person}</option>
            ))}
          </select>
        </label>}
      </div>
      {changingStatus && canChangeStatus && (
        <label className="task-field">
          Ghi chú chuyển trạng thái (bắt buộc)
          <textarea rows={4} value={transitionNote} maxLength={1000} required
            onChange={(event) => setTransitionNote(event.target.value)}
            placeholder="Mô tả tiến độ, kết quả hoặc lý do chuyển trạng thái…" />
        </label>
      )}
      {workflow && card && !canChangeStatus &&
        <p className="task-empty">Cần có người phụ trách; Member chỉ chuyển trạng thái công việc mình phụ trách.</p>}
      {workflow && !card && (workflow.canManage ? (
        <fieldset className="task-detail-section">
          <legend>Người phụ trách (có thể gán sau)</legend>
          {workflow.members.map((person) => (
            <label key={person.id} className="task-checkbox">
              <input type="checkbox" name="assigneeIds" value={person.id} /> {person.fullName}
            </label>
          ))}
        </fieldset>
      ) : <p>Người phụ trách: {workflow.members.find((person) => person.id === workflow.userId)?.fullName ?? 'Bạn'}</p>)}
      <div className="task-form-actions">
        <button type="button" className="task-button" onClick={onClose}>Hủy</button>
        <button className="task-button task-button-primary">
          {card ? 'Lưu thay đổi' : 'Tạo công việc'}
        </button>
      </div>
    </form>
  )
}
