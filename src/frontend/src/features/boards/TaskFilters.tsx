import type { Board, TaskList } from './task-data'
import { TaskIcon } from './TaskIcon'

export type Filters = {
  search: string
  listId: string
  assignee: string
  overdue: boolean
}

type Props = {
  boards: Board[]
  boardId: string
  lists: TaskList[]
  people: (string | { id: string; fullName: string })[]
  filters: Filters
  onBoardChange: (id: string) => void
  onChange: (filters: Filters) => void
}

export function TaskFilters({
  boards,
  boardId,
  lists,
  people,
  filters,
  onBoardChange,
  onChange,
}: Props) {
  return (
    <section className="task-filters" aria-label="Bộ lọc công việc">
      <div className="task-select">
        <select
          aria-label="Dự án"
          value={boardId}
          onChange={(event) => onBoardChange(event.target.value)}
        >
          {!boards.length && <option value="">Chưa có dự án</option>}
          {boards.map((board) => (
            <option key={board.id} value={board.id}>
              {board.name}{board.archived ? ' (lưu trữ)' : ''}
            </option>
          ))}
        </select>
        <TaskIcon name="chevron" />
      </div>

      <div className="task-search">
        <TaskIcon name="search" />
        <input
          type="search"
          aria-label="Tìm công việc"
          placeholder="Tìm theo tiêu đề, mô tả"
          value={filters.search}
          onChange={(event) => onChange({ ...filters, search: event.target.value })}
        />
      </div>

      <div className="task-select">
        <select
          aria-label="Trạng thái"
          value={filters.listId}
          onChange={(event) => onChange({ ...filters, listId: event.target.value })}
        >
          <option value="">Mọi trạng thái</option>
          {lists.map((list) => (
            <option key={list.id} value={list.id}>{list.name}</option>
          ))}
        </select>
        <TaskIcon name="chevron" />
      </div>

      <div className="task-select">
        <select
          aria-label="Người phụ trách"
          value={filters.assignee}
          onChange={(event) => onChange({ ...filters, assignee: event.target.value })}
        >
          <option value="">Mọi người</option>
          <option value="unassigned">Chưa gán</option>
          {people.map((person) => (
            typeof person === 'string'
                ? <option key={person} value={person}>{person}</option>
                : <option key={person.id} value={person.id}>{person.fullName}</option>
          ))}
        </select>
        <TaskIcon name="chevron" />
      </div>

      <label className="task-checkbox">
        <input
          type="checkbox"
          checked={filters.overdue}
          onChange={(event) => onChange({ ...filters, overdue: event.target.checked })}
        />
        Quá hạn
      </label>
    </section>
  )
}
