import { useRef, useState } from 'react'
import { TaskEditor } from '../cards/TaskEditor'
import type { TaskDetails } from '../cards/TaskEditor'
import { ProjectSettings } from './ProjectSettings'
import { TaskDialog } from './TaskDialog'
import { TaskFilters } from './TaskFilters'
import type { Filters } from './TaskFilters'
import { TaskIcon } from './TaskIcon'
import { TaskSidebar } from './TaskSidebar'
import { TaskColumns, TaskTable } from './TaskViews'
import type { DropPosition } from './TaskViews'
import {
  initialBoards,
  initialCards,
  initialLists,
  isOverdue,
  isTerminalList,
  makeLists,
  workspaces,
} from './task-data'
import type { Board, TaskDraft } from './task-data'
import './task-board.css'

const emptyFilters: Filters = { search: '', listId: '', assignee: '', overdue: false }

type Dialog = 'projects' | 'new' | { cardId: string }

export function TaskBoard() {
  const [workspaceId, setWorkspaceId] = useState('alpha')
  const [boards, setBoards] = useState(initialBoards)
  const [lists, setLists] = useState(initialLists)
  const [cards, setCards] = useState(initialCards)
  const [details, setDetails] = useState<Record<string, TaskDetails>>({})
  const [selectedBoardId, setSelectedBoardId] = useState('')
  const [filters, setFilters] = useState(emptyFilters)
  const [view, setView] = useState<'board' | 'list'>('board')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const nextCardNumber = useRef(Math.max(...initialCards.map((card) => Number(card.number))) + 1)

  const workspace = workspaces.find((item) => item.id === workspaceId) ?? workspaces[0]
  const workspaceBoards = boards.filter((board) => board.workspaceId === workspace.id)
  const activeBoard = workspaceBoards.find((board) => !board.archived)
  const archivedBoard = workspaceBoards.find((board) => board.archived)
  const board = workspaceBoards.find((item) => item.id === selectedBoardId)
    ?? activeBoard
    ?? archivedBoard
  const boardLists = lists.filter((list) => list.boardId === board?.id)
  const editable = Boolean(board && !board.archived)
  const visibleLists = boardLists.filter((list) => !filters.listId || list.id === filters.listId)
  const search = filters.search.trim().toLocaleLowerCase('vi')
  const visibleCards = cards.filter((card) => {
    const list = visibleLists.find((item) => item.id === card.listId)
    if (!list) return false
    const content = `${card.title} ${card.description}`.toLocaleLowerCase('vi')
    const assignee = card.assignee || 'unassigned'
    return content.includes(search)
      && (!filters.assignee || filters.assignee === assignee)
      && (!filters.overdue || (list.status !== 'done' && isOverdue(card.dueDate)))
  })
  const openedCard = typeof dialog === 'object' && dialog !== null
    ? cards.find((card) => card.id === dialog.cardId)
    : undefined

  function selectBoard(id: string) {
    setSelectedBoardId(id)
    setFilters(emptyFilters)
  }

  function addBoard(name: string) {
    if (!workspace.canManage) return
    const id = crypto.randomUUID()
    const newBoard = { id, workspaceId: workspace.id, name, archived: false }
    setBoards((current) => [...current, newBoard])
    setLists((current) => [...current, ...makeLists(id)])
    selectBoard(id)
    setDialog(null)
  }

  function updateBoard(updated: Board) {
    if (!workspace.canManage || updated.id !== board?.id) return
    setBoards((current) => current.map((item) => item.id === updated.id ? updated : item))
    setSelectedBoardId(updated.id)
    if (updated.archived !== board.archived) setDialog(null)
  }

  function addList(name: string) {
    if (!board || !editable || !workspace.canManage) return
    const list = { id: crypto.randomUUID(), boardId: board.id, name, status: 'todo', isDefault: false } as const
    setLists((current) => [...current, list])
  }

  function renameList(id: string, name: string) {
    if (!editable || !workspace.canManage) return
    setLists((current) => current.map((item) => item.id === id ? { ...item, name } : item))
  }

  function deleteList(id: string) {
    if (!editable || !workspace.canManage) return
    const list = boardLists.find((item) => item.id === id)
    if (!list || list.isDefault || isTerminalList(list.name) ||
        cards.some((card) => card.listId === id)) return
    setLists((current) => current.filter((item) => item.id !== id))
    setFilters((current) => current.listId === id ? { ...current, listId: '' } : current)
  }

  function moveList(id: string, direction: -1 | 1) {
    if (!editable || !workspace.canManage) return
    const listIndex = boardLists.findIndex((list) => list.id === id)
    const list = boardLists[listIndex]
    const neighbor = boardLists[listIndex + direction]
    if (!list || !neighbor) return

    setLists((current) => current.map((item) => {
      if (item.id === list.id) return neighbor
      if (item.id === neighbor.id) return list
      return item
    }))
  }

  function saveCard(draft: TaskDraft) {
    if (!editable || !boardLists.some((list) => list.id === draft.listId)) return
    const number = openedCard?.number ?? nextCardNumber.current++
    const card = { ...draft, number }
    setCards((current) => openedCard
      ? current.map((item) => item.id === card.id ? card : item)
      : [...current, card])
    setDialog(null)
  }

  function moveCard(id: string, listId: string, position?: DropPosition) {
    if (!editable || position?.cardId === id) return
    if (!boardLists.some((list) => list.id === listId)) return

    setCards((current) => {
      const card = current.find((item) => item.id === id)
      if (!card || !boardLists.some((list) => list.id === card.listId)) return current

      const remaining = current.filter((item) => item.id !== id)
      const targetIndex = remaining.findIndex((item) =>
        item.id === position?.cardId && item.listId === listId,
      )
      const index = targetIndex < 0
        ? remaining.length
        : targetIndex + (position?.after ? 1 : 0)
      remaining.splice(index, 0, { ...card, listId })
      return remaining
    })
  }

  function deleteCard(id: string) {
    if (!editable || !window.confirm('Xóa công việc này?')) return
    setCards((current) => current.filter((item) => item.id !== id))
    setDetails((current) => {
      const remaining = { ...current }
      delete remaining[id]
      return remaining
    })
    setDialog(null)
  }

  function updateDetails(id: string, update: TaskDetails) {
    if (!editable) return
    setDetails((current) => ({
      ...current,
      [id]: { ...current[id], ...update },
    }))
  }

  function openCard(cardId: string) {
    setDialog({ cardId })
  }

  function closeDialog() {
    setDialog(null)
  }

  return (
    <div className="task-layout">
      <TaskSidebar
        workspaceId={workspace.id}
        archived={Boolean(board?.archived)}
        archiveAvailable={Boolean(archivedBoard)}
        overdue={filters.overdue}
        onWorkspaceChange={(id) => {
          setWorkspaceId(id)
          selectBoard('')
        }}
        onShowTasks={() => {
          selectBoard(board?.archived ? (activeBoard?.id ?? '') : (board?.id ?? ''))
          setView('board')
        }}
        onShowProjects={() => setDialog('projects')}
        onShowOverdue={() => setFilters({ ...emptyFilters, overdue: true })}
        onShowArchive={() => archivedBoard && selectBoard(archivedBoard.id)}
      />

      <main className="task-board" style={{ backgroundColor: board?.background ?? undefined }}>
        <header className="task-top">
          <div>
            <h1>Công việc</h1>
            <p>Kéo thả thẻ giữa các cột để đổi trạng thái và thứ tự.</p>
          </div>
          <div className="task-top-actions">
            <div className="task-view-switch" role="group" aria-label="Chế độ xem">
              <button
                type="button"
                aria-pressed={view === 'board'}
                onClick={() => setView('board')}
              >
                <TaskIcon name="board" />
                Bảng
              </button>
              <button
                type="button"
                aria-pressed={view === 'list'}
                onClick={() => setView('list')}
              >
                <TaskIcon name="list" />
                Danh sách
              </button>
            </div>
            <button
              type="button"
              className="task-button task-button-primary"
              disabled={!editable || !boardLists.length}
              onClick={() => setDialog('new')}
            >
              <TaskIcon name="plus" />
              Tạo công việc
            </button>
          </div>
        </header>

        <TaskFilters
          boards={workspaceBoards}
          boardId={board?.id ?? ''}
          lists={boardLists}
          people={workspace.people}
          filters={filters}
          onBoardChange={selectBoard}
          onChange={setFilters}
        />

        {board?.archived && (
          <p className="task-archive-notice" role="status">
            Dự án đã lưu trữ. Bạn có thể xem công việc và tải tệp đính kèm.
          </p>
        )}

        {boardLists.length === 0 ? (
          <p className="task-empty">{board ? 'Dự án chưa có cột.' : 'Chưa có dự án.'}</p>
        ) : view === 'board' ? (
          <TaskColumns
            key={board?.id}
            lists={visibleLists}
            cards={visibleCards}
            editable={editable}
            onOpen={openCard}
            onMove={moveCard}
          />
        ) : (
          <TaskTable lists={visibleLists} cards={visibleCards} onOpen={openCard} />
        )}
      </main>

      {dialog === 'projects' && (
        <TaskDialog title="Quản lý dự án" onClose={closeDialog}>
          <ProjectSettings
            board={board}
            lists={boardLists.map((list) => {
              const cardCount = cards.filter((card) => card.listId === list.id).length
              return { ...list, cardCount, canDelete: !list.isDefault && !isTerminalList(list.name) && cardCount === 0 }
            })}
            canManage={workspace.canManage}
            onAddBoard={addBoard}
            onUpdateBoard={updateBoard}
            onAddList={addList}
            onRenameList={renameList}
            onDeleteList={deleteList}
            onMoveList={moveList}
          />
        </TaskDialog>
      )}

      {(dialog === 'new' || openedCard) && (
        <TaskEditor
          card={openedCard}
          lists={boardLists}
          preferredListId={filters.listId}
          people={workspace.people}
          editable={editable}
          details={openedCard ? details[openedCard.id] : undefined}
          onSave={saveCard}
          onClose={closeDialog}
          onDelete={deleteCard}
          onUpdateDetails={updateDetails}
        />
      )}
    </div>
  )
}
