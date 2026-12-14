import type { FormEvent } from 'react'

export type TaskCard = {
  id: string
  listId: string
  title: string
  description: string
  dueDate: string
  completed: boolean
}

type Props = {
  onSave: (card: TaskCard) => void
} & (
  | { card: TaskCard; lists: { id: string; name: string }[]; listId?: never }
  | { listId: string; card?: never; lists?: never }
)

export function CardForm({ card, lists, listId, onSave }: Props) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const title = String(values.get('title') ?? '').trim()
    if (!title) return
    onSave({
      id: card?.id ?? crypto.randomUUID(),
      listId: String(values.get('listId') ?? listId),
      title,
      description: String(values.get('description') ?? ''),
      dueDate: String(values.get('dueDate') ?? ''),
      completed: values.has('completed'),
    })
    if (!card) event.currentTarget.reset()
  }

  return (
    <form className="task-card-form" onSubmit={handleSubmit}>
      <label>Tiêu đề <input name="title" defaultValue={card?.title} required /></label>
      {card && <>
        <label>Mô tả <textarea name="description" defaultValue={card.description} /></label>
        <label>Hạn chót <input name="dueDate" type="date" defaultValue={card.dueDate} /></label>
        <label>List
          <select name="listId" defaultValue={card.listId}>
            {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
          </select>
        </label>
        <label><input name="completed" type="checkbox" defaultChecked={card.completed} /> Đã hoàn thành</label>
      </>}
      <button>{card ? 'Lưu Card' : 'Tạo Card'}</button>
    </form>
  )
}
