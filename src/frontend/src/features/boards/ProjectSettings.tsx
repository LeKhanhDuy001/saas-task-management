import { useState, type FormEvent } from 'react'
import { isTerminalList, type Board, type TaskList } from './task-data'

type Props = {
  board?: Board
  lists: TaskList[]
  archivedLists?: TaskList[]
  canManage: boolean
  onAddBoard: (name: string) => void
  onUpdateBoard: (board: Board) => void
  onDeleteBoard?: (board: Board, reason: string, confirmation: string) => void
  onAddList: (name: string) => void
  onRenameList: (id: string, name: string) => void
  onArchiveList?: (id: string) => void
  onRestoreList?: (id: string) => void
  onDeleteList?: (id: string) => void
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

function ProjectDeletion({ board, onDelete }: {
  board: Board
  onDelete: (board: Board, reason: string, confirmation: string) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const allowed = board.canDelete === true

  return (
    <section className="task-detail-section">
      <h3>Xóa dự án</h3>
      {!allowed ? (
        <>
          <p className="task-archive-notice">
            {board.canDelete === false
              ? 'Dự án còn công việc (kể cả đã lưu trữ) hoặc nhãn đang sử dụng. Hãy xóa công việc hợp lệ hoặc lưu trữ dự án.'
              : 'Chưa xác minh được điều kiện xóa. Hãy tải lại trang.'}
          </p>
          <button type="button" className="task-button task-button-danger" disabled>Xóa dự án</button>
        </>
      ) : !confirming ? (
        <button type="button" className="task-button task-button-danger"
          onClick={() => setConfirming(true)}>Xóa dự án</button>
      ) : (
        <form className="task-card-form" onSubmit={(event) => {
          event.preventDefault()
          if (confirmation.trim() === board.name && reason.trim()) {
            onDelete(board, reason.trim(), confirmation)
          }
        }}>
          <p className="task-archive-notice">
            Xóa vĩnh viễn dự án <strong>{board.name}</strong> cùng các cột trống và nhãn không còn sử dụng. Không thể khôi phục.
          </p>
          <label className="task-field">
            Lý do xóa (bắt buộc)
            <textarea rows={3} maxLength={1000} required value={reason}
              onChange={(event) => setReason(event.target.value)} />
          </label>
          <label className="task-field">
            Nhập chính xác tên dự án để xác nhận
            <input required value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" />
          </label>
          <div className="task-form-actions">
            <button type="button" className="task-button" onClick={() => {
              setConfirming(false)
              setReason('')
              setConfirmation('')
            }}>Hủy</button>
            <button type="submit" className="task-button task-button-danger"
              disabled={confirmation.trim() !== board.name || !reason.trim()}>Xác nhận xóa vĩnh viễn</button>
          </div>
        </form>
      )}
    </section>
  )
}

function ColumnActions({ list, onDelete, onArchive, onRestore }: {
  list: TaskList
  onDelete?: (id: string) => void
  onArchive?: (id: string) => void
  onRestore?: (id: string) => void
}) {
  const terminal = isTerminalList(list.name)
  const protectedList = list.isDefault === true || terminal
  const canDelete = !protectedList && list.canDelete === true
  const reason = protectedList
    ? 'Cột mặc định hoặc kết thúc — không thể xóa'
    : list.cardCount === undefined
      ? 'Chưa xác minh điều kiện xóa'
      : list.cardCount > 0 ? `${list.cardCount} công việc (gồm cả lưu trữ) — không thể xóa` : 'Không có công việc'

  return (
    <div className="task-column-settings-actions">
      {onDelete && <small className="task-column-settings-hint">{reason}</small>}
      {onArchive && (
        <button type="button" className="task-button" disabled={protectedList}
          onClick={() => onArchive(list.id)}>Lưu trữ cột</button>
      )}
      {onRestore && (
        <button type="button" className="task-button" disabled={terminal}
          onClick={() => onRestore(list.id)}>Khôi phục cột</button>
      )}
      {onDelete && (
        <button type="button" className="task-button task-button-danger" disabled={!canDelete}
          aria-label={`Xóa cột ${list.name}`} title={reason}
          onClick={() => {
            if (canDelete && window.confirm(`Xóa vĩnh viễn cột "${list.name}"? Không thể khôi phục.`)) {
              onDelete(list.id)
            }
          }}>Xóa cột</button>
      )}
    </div>
  )
}

export function ProjectSettings({
  board,
  lists,
  archivedLists = [],
  canManage,
  onAddBoard,
  onUpdateBoard,
  onDeleteBoard,
  onAddList,
  onRenameList,
  onArchiveList,
  onRestoreList,
  onDeleteList,
  onMoveList,
}: Props) {
  if (!canManage) {
    return <p className="task-empty">Chỉ quản trị viên có thể chỉnh sửa dự án và cột.</p>
  }

  return (
    <div className="task-settings">
      <form className="task-inline-form" onSubmit={(event) => submitName(event, onAddBoard)}>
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
          {onDeleteBoard && (
            <ProjectDeletion key={board.id} board={board} onDelete={onDeleteBoard} />
          )}
          {!board.archived && (
            <section className="task-settings-lists">
              <h3>Các cột</h3>
              {lists.map((list, index) => (
                <div className="task-column-settings-row" key={list.id}>
                  <form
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
                  </form>
                  <ColumnActions list={list} onDelete={onDeleteList} onArchive={onArchiveList} />
                </div>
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
              {archivedLists.length > 0 && (
                <>
                  <h3>Các cột đã lưu trữ</h3>
                  {archivedLists.map((list) => (
                    <div className="task-column-settings-row" key={list.id}>
                      <strong>{list.name}</strong>
                      <ColumnActions list={list} onDelete={onDeleteList} onRestore={onRestoreList} />
                    </div>
                  ))}
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
