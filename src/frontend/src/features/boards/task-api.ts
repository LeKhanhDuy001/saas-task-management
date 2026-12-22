import { apiRequest } from '../../lib/api-client'
import { isTerminalList, type Board, type TaskCard, type TaskDraft, type TaskList } from './task-data'

type Page<T> = { items: T[]; page: number; pageSize: number; total: number }
type BoardRow = { id: string; workspaceId: string; name: string; isArchived: boolean; canDelete?: boolean }
type ListRow = { id: string; boardId: string; name: string; isArchived: boolean; isDefault: boolean; cardCount: number; canDelete: boolean }
type CardRow = {
  id: string
  listId: string
  title: string
  description: string | null
  dueDate: string | null
  members: { user: { id: string; fullName: string } }[]
  completedAt: string | null
  isArchived: boolean
}

async function allPages<T>(path: string, signal?: AbortSignal) {
  const items: T[] = []
  const separator = path.includes('?') ? '&' : '?'
  for (let page = 1; ; page++) {
    const url = `${path}${separator}page=${page}&pageSize=100`
    const result = await apiRequest<Page<T>>(url, { signal })
    items.push(...result.items)
    if (items.length >= result.total || !result.items.length) return items
  }
}

function write<T>(path: string, method: string, body?: object) {
  return apiRequest<T>(path, { method, body: JSON.stringify(body) })
}

export function workspaceTaskApi(workspaceId: string) {
  const root = `/workspaces/${workspaceId}`
  return {
    async boards(signal?: AbortSignal): Promise<Board[]> {
      const rows = await allPages<BoardRow>(root + '/boards', signal)
      return rows.map((row) => ({ ...row, archived: row.isArchived }))
    },
    async contents(boardId: string, signal?: AbortSignal) {
      const [columns, rows] = await Promise.all([
        apiRequest<ListRow[]>(`${root}/boards/${boardId}/lists`, { signal }),
        allPages<CardRow>(`${root}/cards?boardId=${boardId}`, signal),
      ])
      const colors: TaskList['status'][] = ['todo', 'doing', 'review']
      const lists: TaskList[] = columns.filter((row) => !row.isArchived).map((row, index) => ({
        ...row, status: isTerminalList(row.name) ? 'done' : colors[index] ?? 'todo',
      }))
      const archivedLists: TaskList[] = columns.filter((row) => row.isArchived).map((row) => ({
        ...row, status: isTerminalList(row.name) ? 'done' : 'todo',
      }))
      const cards: TaskCard[] = rows.filter((row) => !row.isArchived).map((row) => ({
        ...row,
        number: row.id.slice(0, 8),
        description: row.description ?? '',
        dueDate: row.dueDate?.slice(0, 10) ?? '',
        completed: Boolean(row.completedAt) || lists.some((list) => list.id === row.listId && list.status === 'done'),
        assignee: row.members.map(({ user }) => user.fullName).join(', '),
        memberIds: row.members.map(({ user }) => user.id),
      }))
      return { lists, archivedLists, cards }
    },
    addBoard: (name: string) => write<BoardRow>(root + '/boards', 'POST', { name, defaultLists: true }),
    updateBoard: (board: Board) => write(
      `${root}/boards/${board.id}`, 'PATCH', { name: board.name, isArchived: board.archived, background: board.background },
    ),
    deleteBoard: (id: string, reason: string, confirmation: string) =>
      write<void>(`${root}/boards/${id}`, 'DELETE', { reason, confirmation }),
    addList: (boardId: string, name: string, position: number) =>
      write(`${root}/boards/${boardId}/lists`, 'POST', { name, position }),
    updateList: (boardId: string, id: string, body: object) =>
      write(`${root}/boards/${boardId}/lists/${id}`, 'PATCH', body),
    deleteList: (boardId: string, id: string) =>
      write<void>(`${root}/boards/${boardId}/lists/${id}`, 'DELETE'),
    saveCard(draft: TaskDraft, editing: boolean) {
      const body = {
        title: draft.title,
        description: draft.description || null,
        dueDate: draft.dueDate ? draft.dueDate + 'T00:00:00.000Z' : null,
        listId: draft.listId,
        transitionNote: editing ? draft.transitionNote : undefined,
        expectedListId: editing ? draft.expectedListId : undefined,
      }
      return editing
        ? write(`${root}/cards/${draft.id}`, 'PATCH', body)
        : write(`${root}/lists/${draft.listId}/cards`, 'POST', { ...body, assigneeIds: draft.assigneeIds })
    },
    moveCard: (id: string, listId: string, order: { cardId: string; after: boolean } | undefined,
      transitionNote?: string, expectedListId?: string) =>
      write(`${root}/cards/${id}/move/${listId}`, 'POST', {
        order: order ?? null, transitionNote, expectedListId,
      }),
    archiveCard: (id: string) => write(root + '/cards/' + id, 'PATCH', { isArchived: true }),
    deleteCard: (id: string) => write(`${root}/cards/${id}`, 'DELETE'),
  }
}
