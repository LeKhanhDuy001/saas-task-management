import type { FormEvent } from 'react'
import type { TaskCard, TaskDraft, TaskList } from '../boards/task-data'

type Props = {
  card?: TaskCard
  lists: TaskList[]
  preferredListId: string
  people: string[]
  onSave: (card: TaskDraft) => void
  onClose: () => void
}

export function CardForm({ card, lists, preferredListId, people, onSave, onClose }: Props) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const title = String(values.get('title') ?? '').trim()
    if (!title) return

    onSave({
      id: card?.id ?? crypto.randomUUID(),
      listId: String(values.get('listId') ?? ''),
      title,
      description: String(values.get('description') ?? '').trim(),
      dueDate: String(values.get('dueDate') ?? ''),
      assignee: String(values.get('assignee') ?? ''),
    })
  }

  const defaultList = lists.find((list) => list.id === preferredListId) ?? lists[0]

  return (
    <form className="task-card-form" onSubmit={handleSubmit}>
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
          <select name="listId" defaultValue={card?.listId ?? defaultList?.id} required>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>{list.name}</option>
            ))}
          </select>
        </label>
        <label className="task-field">
          Hạn chót
          <input name="dueDate" type="date" defaultValue={card?.dueDate} />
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
      <div className="task-form-actions">
        <button type="button" className="task-button" onClick={onClose}>Hủy</button>
        <button className="task-button task-button-primary">
          {card ? 'Lưu thay đổi' : 'Tạo công việc'}
        </button>
      </div>
    </form>
  )
}
