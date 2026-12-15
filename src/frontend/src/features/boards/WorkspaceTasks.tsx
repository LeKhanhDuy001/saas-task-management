import { useEffect, useMemo, useRef, useState } from 'react'
import type { Workspace, WorkspaceMember } from '../workspaces/api/workspaces.api'
import { CardActivity } from '../cards/CardActivity'
import { CardForm } from '../cards/CardForm'
import { ProjectSettings } from './ProjectSettings'
import { TaskDialog } from './TaskDialog'
import { TaskFilters, type Filters } from './TaskFilters'
import { TaskColumns, TaskTable } from './TaskViews'
import { workspaceTaskApi } from './task-api'
import { formatDueDate, isOverdue, type Board, type TaskCard, type TaskList } from './task-data'
import './task-board.css'

const initialFilters: Filters = { search: '', listId: '', assignee: '', overdue: false }

type Props = { workspace: Workspace; members: WorkspaceMember[]; userId: string }
export function WorkspaceTasks({ workspace, members, userId }: Props) {
  const api = useMemo(() => workspaceTaskApi(workspace.id), [workspace.id])
  const [boards, setBoards] = useState<Board[]>([])
  const [selectedId, selectId] = useState('')
  const [contents, setContents] = useState<{
    boardId: string
    lists: TaskList[]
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
  const board = boards.find((item) => item.id === selectedId)
    ?? boards.find((item) => !item.archived) ?? boards[0]
  const data = contents?.boardId === board?.id ? contents : undefined
  const lists = data?.lists ?? []
  const cards = data?.cards ?? []
  const canManage = workspace.role !== 'MEMBER'
  const editable = Boolean(board && !board.archived && !busy && !loading)
  const opened = dialog && typeof dialog === 'object' ? dialog : undefined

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
  const feedback = error && <p role="alert" className="task-empty">{error}</p>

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
            disabled={!editable || !lists.length}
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
      {!dialog && feedback}
      {error && !dialog && <button onClick={() => refresh((n) => n + 1)}>Thử lại</button>}
      {loading ? <p role="status">Đang tải công việc…</p> : !lists.length ? (
        <p className="task-empty">{board ? 'Dự án chưa có cột.' : 'Workspace chưa có dự án.'}</p>
      ) : view === 'board' ? (
        <TaskColumns
          lists={shownLists} cards={shownCards} editable={editable} onOpen={open}
          onMove={(id, listId, order) => void change(() => api.moveCard(id, listId, order))}
        />
      ) : <TaskTable lists={shownLists} cards={shownCards} onOpen={open} />}

      {dialog === 'settings' && (
        <TaskDialog title="Quản lý dự án" onClose={() => setDialog(null)}>
          {feedback}
          <fieldset disabled={busy}>
            <ProjectSettings
              board={board} lists={lists} canManage={canManage}
              onAddBoard={(name) => void change(async () => selectBoard((await api.addBoard(name)).id))}
              onUpdateBoard={(item) => void change(() => api.updateBoard(item))}
              onAddList={(name) => board && void change(() =>
                api.addList(board.id, name, lists.length + 1))}
              onRenameList={(id, name) => board && void change(() =>
                api.updateList(board.id, id, { name }))}
              onArchiveList={(id) => board && void change(() =>
                api.updateList(board.id, id, { isArchived: true }))}
              onMoveList={(id, direction) => board && void change(() =>
                api.updateList(board.id, id, { direction }))}
            />
          </fieldset>
        </TaskDialog>
      )}
      {(opened || dialog === 'new') && (
        <TaskDialog title={opened?.title ?? 'Tạo công việc'} onClose={() => { setDialog(null); refresh((n) => n + 1) }}>
          {feedback}
          {board?.archived && opened ? (
            <p>{opened.description} {opened.dueDate && formatDueDate(opened.dueDate)}</p>
          ) : (
            <fieldset disabled={busy}>
              <CardForm
                card={opened} lists={lists} preferredListId={filters.listId} people={[]}
                onClose={() => setDialog(null)}
                onSave={(draft) => void change(() => api.saveCard(draft, Boolean(opened)))}
              />
              {opened && (
                <div className="task-form-actions">
                  <button className="task-button" onClick={() => void change(() =>
                    api.complete(opened.id, !opened.completed))}>
                    {opened.completed ? 'Mở lại công việc' : 'Đánh dấu hoàn thành'}
                  </button>
                  <button className="task-button" onClick={() => void change(() =>
                    api.archiveCard(opened.id))}>Lưu trữ công việc</button>
                  {canManage && <button className="task-button task-button-danger" onClick={() => {
                    if (window.confirm('Xóa công việc này?')) void change(() => api.deleteCard(opened.id))
                  }}>Xóa công việc</button>}
                </div>
              )}
            </fieldset>
          )}
          {opened && (
            <CardActivity cardId={opened.id} workspace={workspace} members={members}
              userId={userId} readOnly={Boolean(board?.archived)} />
          )}
        </TaskDialog>
      )}
    </section>
  )
}
