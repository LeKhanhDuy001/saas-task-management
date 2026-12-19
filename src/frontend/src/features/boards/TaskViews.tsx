import { useState } from 'react'
import type { DragEvent } from 'react'
import { formatDueDate, isOverdue } from './task-data'
import type { TaskCard, TaskList } from './task-data'
import { TaskIcon } from './TaskIcon'

type ViewProps = {
  lists: TaskList[]
  cards: TaskCard[]
  onOpen: (id: string) => void
}

export type DropPosition = {
  cardId: string
  after: boolean
}

type ColumnsProps = ViewProps & {
  editable: boolean
  onMove: (cardId: string, listId: string, position?: DropPosition) => void
}

function StatusDot({ status }: { status: TaskList['status'] }) {
  return <span aria-hidden="true" className={`task-status-dot is-${status}`} />
}

function TaskDueDate({ card, list }: { card: TaskCard; list: TaskList }) {
  if (!card.dueDate) return null
  const overdue = !(card.completed ?? (list.status === 'done')) && isOverdue(card.dueDate)

  return (
    <time
      className={overdue ? 'task-due is-overdue' : 'task-due'}
      dateTime={card.dueDate}
      aria-label={`${overdue ? 'Quá hạn ' : ''}${formatDueDate(card.dueDate)}`}
    >
      <TaskIcon name="calendar" />
      {formatDueDate(card.dueDate)}
    </time>
  )
}

export function TaskColumns({ lists, cards, editable, onOpen, onMove }: ColumnsProps) {
  const [draggedId, setDraggedId] = useState('')

  function allowDrop(event: DragEvent) {
    if (!editable || !draggedId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  function drop(event: DragEvent, listId: string, position?: DropPosition) {
    if (!editable || !draggedId) return
    event.preventDefault()
    event.stopPropagation()
    onMove(draggedId, listId, position)
    setDraggedId('')
  }

  return (
    <div className="task-columns">
      {lists.map((list) => {
        const listCards = cards.filter((card) => card.listId === list.id)

        return (
          <section
            key={list.id}
            className="task-column"
            data-dragging={Boolean(draggedId)}
            aria-labelledby={`column-${list.id}`}
            onDragOver={allowDrop}
            onDrop={(event) => drop(event, list.id)}
          >
            <header className="task-column-header">
              <TaskIcon name="grip" />
              <StatusDot status={list.status} />
              <h2 id={`column-${list.id}`}>{list.name}</h2>
              <span className="task-count" aria-label={`${listCards.length} công việc`}>
                {listCards.length}
              </span>
            </header>

            <div className="task-column-cards">
              {listCards.length === 0 && (
                <p className="task-column-empty">
                  {editable ? 'Kéo thẻ vào đây' : 'Chưa có công việc'}
                </p>
              )}
              {listCards.map((card) => (
                <button
                  type="button"
                  key={card.id}
                  className="task-tile"
                  draggable={editable && !card.completed}
                  data-dragged={draggedId === card.id}
                  onClick={() => onOpen(card.id)}
                  onDragStart={(event) => {
                    if (!editable || card.completed) { event.preventDefault(); return }
                    event.dataTransfer.setData('text/plain', card.id)
                    event.dataTransfer.effectAllowed = 'move'
                    setDraggedId(card.id)
                  }}
                  onDragEnd={() => setDraggedId('')}
                  onDrop={(event) => {
                    const bounds = event.currentTarget.getBoundingClientRect()
                    drop(event, list.id, {
                      cardId: card.id,
                      after: event.clientY > bounds.top + bounds.height / 2,
                    })
                  }}
                >
                  <span className="task-tile-id">#{card.number}</span>
                  <strong className="task-tile-title">{card.completed && '✓ '}{card.title}</strong>
                  {card.description && (
                    <span className="task-tile-description">{card.description}</span>
                  )}
                  <span className="task-tile-footer">
                    <TaskDueDate card={card} list={list} />
                    <span className="task-tile-assignee">{card.assignee || 'Chưa gán'}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export function TaskTable({ lists, cards, onOpen }: ViewProps) {
  const rows = lists.flatMap((list) =>
    cards.filter((card) => card.listId === list.id).map((card) => ({ card, list })),
  )

  if (!rows.length) return <p className="task-empty">Chưa có công việc phù hợp.</p>

  return (
    <div className="task-table-wrap">
      <table className="task-table">
        <thead>
          <tr>
            <th scope="col">Công việc</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">Hạn chót</th>
            <th scope="col">Người phụ trách</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ card, list }) => (
            <tr key={card.id}>
              <td>
                <button type="button" onClick={() => onOpen(card.id)}>
                  <span className="task-tile-id">#{card.number}</span>
                  <strong>{card.completed && '✓ '}{card.title}</strong>
                </button>
              </td>
              <td>
                <span className="task-status">
                  <StatusDot status={list.status} />
                  {list.name}
                </span>
              </td>
              <td><TaskDueDate card={card} list={list} /></td>
              <td>{card.assignee || 'Chưa gán'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
