export type Board = {
  id: string
  workspaceId: string
  name: string
  background?: string | null
  archived: boolean
  canDelete?: boolean
}

type Status = 'todo' | 'doing' | 'review' | 'done'

export type TaskList = {
  id: string
  boardId: string
  name: string
  status: Status
  isDefault?: boolean
  cardCount?: number
  canDelete?: boolean
}

export type TaskDraft = {
  id: string
  listId: string
  title: string
  description: string
  dueDate: string
  assignee: string
  assigneeIds?: string[]
  transitionNote?: string
  expectedListId?: string
}

export type TaskCard = TaskDraft & { number: number | string; completed?: boolean; memberIds?: string[] }

export const workspaces = [
  { id: 'alpha', name: 'Workspace Alpha', canManage: true, people: ['An', 'Minh'] },
  { id: 'beta', name: 'Workspace Beta', canManage: false, people: ['Linh'] },
]

export const initialBoards: Board[] = [
  { id: 'cloud', workspaceId: 'alpha', name: 'Dự án Cloud', archived: false },
  { id: 'trial', workspaceId: 'alpha', name: 'Dự án thử nghiệm', archived: true },
  { id: 'marketing', workspaceId: 'beta', name: 'Marketing Beta', archived: false },
]

const statuses = [
  { status: 'todo', name: 'Cần làm' },
  { status: 'doing', name: 'Đang làm' },
  { status: 'review', name: 'Chờ duyệt' },
  { status: 'done', name: 'Hoàn thành' },
] satisfies { status: Status; name: string }[]

export function makeLists(boardId: string): TaskList[] {
  return statuses.map(({ status, name }) => ({
    id: `${boardId}-${status}`,
    boardId,
    name,
    status,
    isDefault: true,
  }))
}

export const initialLists = initialBoards.flatMap((board) => makeLists(board.id))

export const initialCards: TaskCard[] = [
  {
    id: 'vpc',
    listId: 'cloud-todo',
    number: 1,
    title: 'Thiết kế VPC',
    description: 'Phân chia subnet cho hai Availability Zone.',
    dueDate: '2026-11-13',
    assignee: 'An',
  },
  {
    id: 'postgres',
    listId: 'cloud-doing',
    number: 2,
    title: 'Cấu hình PostgreSQL',
    description: 'Kiểm tra kết nối Prisma và migration.',
    dueDate: '2026-12-02',
    assignee: 'Minh',
  },
  {
    id: 'backup',
    listId: 'cloud-review',
    number: 3,
    title: 'Rà soát quy trình sao lưu',
    description: '',
    dueDate: '2026-12-09',
    assignee: '',
  },
  {
    id: 'prototype',
    listId: 'trial-todo',
    number: 4,
    title: 'Phác thảo quy trình tạo công việc',
    description: 'Ghi nhận yêu cầu cho bản thử nghiệm.',
    dueDate: '2026-11-13',
    assignee: '',
  },
]

export function formatDueDate(date: string) {
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year}`
}

export function isOverdue(date: string) {
  if (!date) return false
  const today = new Date()
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day) <
    new Date(today.getFullYear(), today.getMonth(), today.getDate())
}

// Match backend business-date validation, independent of the browser's timezone.
export function taskTomorrow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: string) => parts.find((item) => item.type === type)?.value
  const date = new Date(`${part('year')}-${part('month')}-${part('day')}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

export function isTerminalList(name: string) {
  const normalized = name.trim().normalize('NFC').toLocaleLowerCase('vi')
  return normalized === 'hoàn thành' || normalized === 'done'
}

// Always use the full active list order, not the currently filtered columns.
export function isSequentialTaskTransition(lists: readonly TaskList[], fromId: string, toId: string) {
  const from = lists.findIndex((list) => list.id === fromId)
  const to = lists.findIndex((list) => list.id === toId)
  return from !== -1 && to !== -1 && lists[from].status !== 'done' &&
    Math.abs(to - from) === 1
}
