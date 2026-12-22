import { useEffect, useMemo, useRef, useState } from 'react'
import type { Workspace, WorkspaceMember } from '../workspaces/api/workspaces.api'
import { CardActivity } from '../cards/CardActivity'
import { CardForm } from '../cards/CardForm'
import { ProjectSettings } from './ProjectSettings'
import { TaskDialog } from './TaskDialog'
import { TaskFilters, type Filters } from './TaskFilters'
import { TaskColumns, TaskTable, type DropPosition } from './TaskViews'
import { workspaceTaskApi } from './task-api'
import { formatDueDate, isOverdue, isSequentialTaskTransition, type Board, type TaskCard, type TaskList } from './task-data'
import './task-board.css'

const initialFilters: Filters = { search: '', listId: '', assignee: '', overdue: false }

type PendingMove = {
  cardId: string
  title: string
  fromListId: string
  toListId: string
  fromName: string
  toName: string
  terminal: boolean
  order?: DropPosition
}

type Props = { workspace: Workspace; members: WorkspaceMember[]; userId: string }
export function WorkspaceTasks({ workspace, members, userId }: Props) {
  const api = useMemo(() => workspaceTaskApi(workspace.id), [workspace.id])
  const [boards, setBoards] = useState<Board[]>([])
  const [selectedId, selectId] = useState('')
  const [contents, setContents] = useState<{
    boardId: string
    lists: TaskList[]
    archivedLists: TaskList[]
    cards: TaskCard[]
  }>()
  const [revision, refresh] = useState(0)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const [filters, setFilters] = useState(initialFilters)
  const [view, setView] = useState<'board' | 'list'>('board')
  const [dialog, setDialog] = useState<'settings' | 'new' | TaskCard | null>(null)
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null)
  const [transitionNote, setTransitionNote] = useState('')
  const board = boards.find((item) => item.id === selectedId)
    ?? boards.find((item) => !item.archived) ?? boards[0]
  const data = contents?.boardId === board?.id ? contents : undefined
  const lists = data?.lists ?? []
  const cards = data?.cards ?? []
  const canManage = workspace.role === 'OWNER' || workspace.role === 'ADMIN'
  const editable = Boolean(board && !board.archived && !busy && !loading && !pendingMove)
  const opened = dialog && typeof dialog === 'object' ? cards.find((card) => card.id === dialog.id) ?? dialog : undefined
  const readOnly = Boolean(board?.archived || opened?.completed)
  // Do not use the visual status color: custom columns may also have status 'todo'.
  const firstListId = lists.find((list) => list.status !== 'done')?.id
  const deleteReason = !opened ? ''
    : opened.listId !== firstListId ? 'Chỉ được xóa công việc ở trạng thái đầu tiên.'
      : opened.memberIds?.length || opened.assignee ? 'Không thể xóa công việc đã có người phụ trách.'
        : ''

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      setLoading(true)
      setError('')
      try {
        const projects = await api.boards(signal)
        const current = projects.find((item) => item.id === selectedId)
          ?? projects.find((item) => !item.archived) ?? projects[0]
        const result = current ? await api.contents(current.id, signal) : undefined
        if (signal.aborted) return
        setBoards(projects)
        setContents(current && result ? { boardId: current.id, ...result } : undefined)
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Lỗi tải công việc')
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [api, revision, selectedId])

  async function change(action: () => Promise<unknown>) {
    if (writing.current) return
    writing.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      setDialog(null)
      refresh((n) => n + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Lỗi lưu công việc')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  function selectBoard(id: string) {
    setFilters(initialFilters)
    selectId(id)
  }

  const shownLists = lists.filter((list) => !filters.listId || list.id === filters.listId)
  const search = filters.search.trim().toLocaleLowerCase('vi')
  const shownCards = cards.filter((card) =>
    shownLists.some((list) => list.id === card.listId)
    && (card.title + ' ' + card.description).toLocaleLowerCase('vi').includes(search)
    && (!filters.overdue || (!card.completed && isOverdue(card.dueDate)))
    && (!filters.assignee || (filters.assignee === 'unassigned'
      ? !card.memberIds?.length : card.memberIds?.includes(filters.assignee))),
  )
  const open = (id: string) => setDialog(cards.find((card) => card.id === id) ?? null)
  const feedback = error && <p role="alert" className="task-alert">{error}</p>

  return (
    <section className="task-board workspace-tasks" aria-label="Công việc"
      style={{ backgroundColor: board?.background ?? undefined }}>
      <header className="task-top">
        <div><h1>Công việc</h1><p>{workspace.name}</p></div>
        <div className="task-top-actions">
          <div className="task-view-switch" role="group" aria-label="Chế độ xem">
            <button aria-pressed={view === 'board'} onClick={() => setView('board')}>Bảng</button>
            <button aria-pressed={view === 'list'} onClick={() => setView('list')}>Danh sách</button>
          </div>
          {canManage && (
            <button className="task-button" onClick={() => setDialog('settings')}>Dự án</button>
          )}
          <button
            className="task-button task-button-primary"
            disabled={!editable || !lists.some((list) => list.status !== 'done')}
            onClick={() => setDialog('new')}
          >Tạo công việc</button>
        </div>
      </header>
      <TaskFilters
        boards={boards}
        boardId={board?.id ?? ''}
        lists={lists}
        people={members}
        filters={filters}
        onBoardChange={selectBoard}
        onChange={setFilters}
      />
      {board?.archived && <p className="task-archive-notice">Dự án đã lưu trữ. Chỉ xem.</p>}
      {!dialog && !pendingMove && feedback}
      {error && !dialog && !pendingMove && <button type="button" className="task-button" onClick={() => refresh((n) => n + 1)}>Thử lại</button>}
      {loading ? <p role="status">Đang tải công việc…</p> : !lists.length ? (
        <p className="task-empty">{board ? 'Dự án chưa có cột.' : 'Workspace chưa có dự án.'}</p>
      ) : view === 'board' ? (
        <TaskColumns
          lists={shownLists} cards={shownCards} editable={editable} onOpen={open}
          onMove={(id, listId, order) => {
            const card = cards.find((item) => item.id === id)
            if (!card || card.completed) return
            if (card.listId !== listId && !isSequentialTaskTransition(lists, card.listId, listId)) {
              setError('Chỉ được chuyển công việc sang trạng thái liền kề.')
              return
            }
            if (card.listId !== listId && (!card.memberIds?.length ||
              (!canManage && !card.memberIds.includes(userId)))) {
              setError('Cần có người phụ trách; Member chỉ chuyển trạng thái công việc mình phụ trách.')
              return
            }
            if (card.listId === listId) {
              // Dropping on the card itself is a no-op.
              if (order?.cardId !== id) void change(() => api.moveCard(id, listId, order))
              return
            }
            const from = lists.find((list) => list.id === card.listId)
            const to = lists.find((list) => list.id === listId)
            if (!from || !to) return
            setError('')
            setTransitionNote('')
            setPendingMove({
              cardId: id, title: card.title, fromListId: from.id, toListId: to.id,
              fromName: from.name, toName: to.name, terminal: to.status === 'done', order,
            })
          }}
        />
      ) : <TaskTable lists={shownLists} cards={shownCards} onOpen={open} />}

      {pendingMove && (
        <TaskDialog title="Xác nhận chuyển trạng thái" onClose={() => {
          if (!writing.current) { setPendingMove(null); setTransitionNote(''); setError('') }
        }}>
          <form className="task-card-form" onSubmit={(event) => {
            event.preventDefault()
            const note = transitionNote.trim()
            if (!note || busy) return
            const move = pendingMove
            void change(async () => {
              await api.moveCard(move.cardId, move.toListId, move.order, note, move.fromListId)
              setPendingMove(null)
              setTransitionNote('')
            })
          }}>
            {feedback}
            <p><strong>{pendingMove.title}</strong></p>
            <p>{pendingMove.fromName} → <strong>{pendingMove.toName}</strong></p>
            {pendingMove.terminal && <p className="task-archive-notice">Sau khi hoàn thành, công việc sẽ bị khóa và không thể chỉnh sửa.</p>}
            <label className="task-field">
              Ghi chú chuyển trạng thái (bắt buộc)
              <textarea rows={5} maxLength={1000} required autoFocus disabled={busy}
                value={transitionNote} onChange={(event) => setTransitionNote(event.target.value)}
                placeholder="Mô tả tiến độ, kết quả hoặc lý do chuyển trạng thái…" />
            </label>
            <p>Ghi chú được lưu vào phần Bình luận, không ghi đè mô tả công việc.</p>
            <div className="task-form-actions">
              <button type="button" className="task-button" disabled={busy} onClick={() => {
                setPendingMove(null); setTransitionNote(''); setError('')
              }}>Hủy</button>
              <button type="submit" className="task-button task-button-primary"
                disabled={busy || !transitionNote.trim()}>{busy ? 'Đang lưu…' : 'Xác nhận chuyển'}</button>
            </div>
          </form>
        </TaskDialog>
      )}
      {dialog === 'settings' && (
        <TaskDialog title="Quản lý dự án" onClose={() => { if (!writing.current) setDialog(null) }}>
          {feedback}
          <fieldset disabled={busy || loading}>
            <ProjectSettings
              board={board} lists={lists} archivedLists={data?.archivedLists ?? []} canManage={canManage}
              onAddBoard={(name) => void change(async () => selectBoard((await api.addBoard(name)).id))}
              onUpdateBoard={(item) => void change(() => api.updateBoard(item))}
              onDeleteBoard={(item, reason, confirmation) => void change(async () => {
                await api.deleteBoard(item.id, reason, confirmation)
                setBoards((current) => current.filter((project) => project.id !== item.id))
                setContents(undefined)
                selectBoard('')
              })}
              onAddList={(name) => board && void change(() =>
                api.addList(board.id, name, lists.length + 1))}
              onRenameList={(id, name) => board && void change(() =>
                api.updateList(board.id, id, { name }))}
              onArchiveList={(id) => board && void change(() =>
                api.updateList(board.id, id, { isArchived: true }))}
              onRestoreList={(id) => board && void change(() =>
                api.updateList(board.id, id, { isArchived: false }))}
              onDeleteList={(id) => board && void change(async () => {
                await api.deleteList(board.id, id)
                setFilters((current) => current.listId === id ? { ...current, listId: '' } : current)
              })}
              onMoveList={(id, direction) => board && void change(() =>
                api.updateList(board.id, id, { direction }))}
            />
          </fieldset>
        </TaskDialog>
      )}
      {(opened || dialog === 'new') && (
        <TaskDialog title={opened?.title ?? 'Tạo công việc'} onClose={() => { setDialog(null); refresh((n) => n + 1) }}>
          {feedback}
          {readOnly && opened ? (
            <>
              <p className="task-archive-notice">{opened.completed ? 'Công việc đã hoàn thành — chỉ xem.' : 'Dự án đã lưu trữ — chỉ xem.'}</p>
              <dl className="task-readonly">
                <div><dt>Mô tả</dt><dd>{opened.description || '—'}</dd></div>
                <div><dt>Trạng thái</dt><dd>{opened.completed ? 'Hoàn thành' : lists.find((list) => list.id === opened.listId)?.name}</dd></div>
                <div><dt>Người phụ trách</dt><dd>{opened.assignee || 'Chưa gán'}</dd></div>
                <div><dt>Hạn chót</dt><dd>{opened.dueDate ? formatDueDate(opened.dueDate) : '—'}</dd></div>
              </dl>
            </>
          ) : (
            <fieldset disabled={busy}>
              <CardForm
                card={opened} lists={lists} preferredListId={filters.listId} people={[]}
                workflow={{ members, userId, canManage }}
                onClose={() => setDialog(null)}
                onSave={(draft) => void change(() => api.saveCard(draft, Boolean(opened)))}
              />
              {opened && (
                <>
                  <div className="task-form-actions">
                    <button className="task-button" onClick={() => void change(() =>
                      api.archiveCard(opened.id))}>Lưu trữ công việc</button>
                    {canManage && <button className="task-button task-button-danger"
                      disabled={!editable || Boolean(deleteReason)}
                      onClick={() => {
                        if (!editable || deleteReason) return
                        if (window.confirm('Xóa vĩnh viễn công việc này?')) void change(() => api.deleteCard(opened.id))
                      }}>Xóa công việc</button>}
                  </div>
                  {canManage && deleteReason && <p className="task-alert">{deleteReason}</p>}
                </>
              )}
            </fieldset>
          )}
          {opened && (
            <CardActivity cardId={opened.id} workspace={workspace} members={members}
              userId={userId} readOnly={readOnly}
              onMemberIdsChange={(ids) => setContents((current) => current && ({
                ...current, cards: current.cards.map((card) => card.id === opened.id
                  ? { ...card, memberIds: ids, assignee: members.filter((member) => ids.includes(member.id)).map((member) => member.fullName).join(', ') }
                  : card),
              }))} />
          )}
        </TaskDialog>
      )}
    </section>
  )
}
