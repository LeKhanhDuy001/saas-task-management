import type { FormEvent } from 'react'
import { isTerminalList, type Board, type TaskList } from './task-data'

type Props = {
  board?: Board
  lists: TaskList[]
  canManage: boolean
  onAddBoard: (name: string) => void
  onUpdateBoard: (board: Board) => void
  onAddList: (name: string) => void
  onRenameList: (id: string, name: string) => void
  onArchiveList?: (id: string) => void
  onMoveList: (id: string, direction: -1 | 1) => void
}

function submitName(
  event: FormEvent<HTMLFormElement>,
  action: (name: string) => void,
  reset = false,
) {
  event.preventDefault()
  const form = event.currentTarget
  const name = String(new FormData(form).get('name') ?? '').trim()
  if (!name) return
  action(name)
  if (reset) form.reset()
}

export function ProjectSettings({
  board,
  lists,
  canManage,
  onAddBoard,
  onUpdateBoard,
  onAddList,
  onRenameList,
  onArchiveList,
  onMoveList,
}: Props) {
  if (!canManage) {
    return <p className="task-empty">Chỉ quản trị viên có thể chỉnh sửa dự án và cột.</p>
  }

  return (
    <div className="task-settings">
      <form className="task-inline-form" onSubmit={(event) => submitName(event, onAddBoard, true)}>
        <label className="task-field">
          Tên dự án mới
          <input name="name" required />
        </label>
        <button className="task-button task-button-primary">Tạo dự án</button>
      </form>

      {board && (
        <>
          {!board.archived && (
            <form
              key={board.id}
              className="task-inline-form"
              onSubmit={(event) => submitName(event, (name) => onUpdateBoard({ ...board, name }))}
            >
              <label className="task-field">
                Tên dự án hiện tại
                <input name="name" defaultValue={board.name} required />
              </label>
              <button className="task-button">Đổi tên</button>
            </form>
          )}
          {!board.archived && (
            <label className="task-field">
              Màu nền dự án
              <select value={board.background ?? ''} onChange={(event) =>
                onUpdateBoard({ ...board, background: event.target.value || null })}>
                <option value="">Mặc định</option>
                <option value="#eef4ff">Xanh lam</option>
                <option value="#edf7f1">Xanh lá</option>
                <option value="#fff5e6">Cam nhạt</option>
              </select>
            </label>
          )}
          <button
            type="button"
            className="task-button task-settings-archive"
            onClick={() => onUpdateBoard({ ...board, archived: !board.archived })}
          >
            {board.archived ? 'Khôi phục dự án' : 'Lưu trữ dự án'}
          </button>
          {!board.archived && (
            <section className="task-settings-lists">
              <h3>Các cột</h3>
              {lists.map((list, index) => (
                <form
                  key={list.id}
                  className="task-inline-form"
                  onSubmit={(event) => submitName(event, (name) => onRenameList(list.id, name))}
                >
                  <input
                    aria-label={`Tên cột ${list.name}`}
                    name="name"
                    defaultValue={list.name}
                    disabled={isTerminalList(list.name)}
                    required
                  />
                  <button className="task-button" disabled={isTerminalList(list.name)}>Đổi tên</button>
                  <button
                    type="button"
                    className="task-button"
                    aria-label={`Chuyển ${list.name} sang trước`}
                    disabled={index === 0 || isTerminalList(list.name)}
                    onClick={() => onMoveList(list.id, -1)}
                  >←</button>
                  <button
                    type="button"
                    className="task-button"
                    aria-label={`Chuyển ${list.name} sang sau`}
                    disabled={index === lists.length - 1 || isTerminalList(list.name) || isTerminalList(lists[index + 1]?.name ?? '')}
                    onClick={() => onMoveList(list.id, 1)}
                  >→</button>
                  {onArchiveList && <button type="button" className="task-button"
                    disabled={isTerminalList(list.name)} onClick={() => onArchiveList(list.id)}>Lưu trữ cột</button>}
                </form>
              ))}
              <form
                className="task-inline-form"
                onSubmit={(event) => submitName(event, onAddList, true)}
              >
                <label className="task-field">
                  Tên cột mới
                  <input name="name" required />
                </label>
                <button className="task-button">Thêm cột</button>
              </form>
            </section>
          )}
        </>
      )}
    </div>
  )
}
