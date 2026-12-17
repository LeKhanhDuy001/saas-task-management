import { apiRequest } from '../../lib/api-client'
import type { Board, TaskCard, TaskDraft, TaskList } from './task-data'

type Page<T> = { items: T[]; page: number; pageSize: number; total: number }
type BoardRow = { id: string; workspaceId: string; name: string; isArchived: boolean }
type ListRow = { id: string; boardId: string; name: string; isArchived: boolean }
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
      const colors: TaskList['status'][] = ['todo', 'doing', 'review', 'done']
      const lists: TaskList[] = columns.filter((row) => !row.isArchived).map((row, index) => ({
        ...row, status: colors[index] ?? 'todo',
      }))
      const cards: TaskCard[] = rows.filter((row) => !row.isArchived).map((row) => ({
        ...row,
        number: row.id.slice(0, 8),
        description: row.description ?? '',
        dueDate: row.dueDate?.slice(0, 10) ?? '',
        completed: Boolean(row.completedAt),
        assignee: row.members.map(({ user }) => user.fullName).join(', '),
        memberIds: row.members.map(({ user }) => user.id),
      }))
      return { lists, cards }
    },
    addBoard: (name: string) => write<BoardRow>(root + '/boards', 'POST', { name, defaultLists: true }),
    updateBoard: (board: Board) => write(
      `${root}/boards/${board.id}`, 'PATCH', { name: board.name, isArchived: board.archived, background: board.background },
    ),
    addList: (boardId: string, name: string, position: number) =>
      write(`${root}/boards/${boardId}/lists`, 'POST', { name, position }),
    updateList: (boardId: string, id: string, body: object) =>
      write(`${root}/boards/${boardId}/lists/${id}`, 'PATCH', body),
    saveCard(draft: TaskDraft, editing: boolean) {
      const body = {
        title: draft.title,
        description: draft.description || null,
        dueDate: draft.dueDate ? draft.dueDate + 'T00:00:00.000Z' : null,
        listId: draft.listId,
      }
      return editing
        ? write(`${root}/cards/${draft.id}`, 'PATCH', body)
        : write(`${root}/lists/${draft.listId}/cards`, 'POST', body)
    },
    moveCard: (id: string, listId: string, order: { cardId: string; after: boolean } | undefined) =>
      write(`${root}/cards/${id}/move/${listId}`, 'POST', { order: order ?? null }),
    archiveCard: (id: string) => write(root + '/cards/' + id, 'PATCH', { isArchived: true }),
    deleteCard: (id: string) => write(`${root}/cards/${id}`, 'DELETE'),
    complete: (id: string, completed: boolean) => write(
      `${root}/cards/${id}`, 'PATCH', { completedAt: completed ? new Date().toISOString() : null },
    ),
  }
}
