import { useState } from 'react'
import type { FormEvent } from 'react'
import { MockAttachments } from '../attachments/MockAttachments'
import type { LocalAttachment } from '../attachments/MockAttachments'
import { CardCollaboration } from '../cards/CardCollaboration'
import type { Collaboration } from '../cards/CardCollaboration'
import { CardForm } from '../cards/CardForm'
import type { TaskCard } from '../cards/CardForm'
import './task-board.css'

const workspaces = [
  { id: 'alpha', name: 'Workspace Alpha', canManage: true },
  { id: 'beta', name: 'Workspace Beta', canManage: false },
]

type Board = { id: string; workspaceId: string; name: string; archived: boolean }
type List = { id: string; boardId: string; name: string }

export function TaskBoard() {
  const [workspaceId, setWorkspaceId] = useState('alpha')
  const [boards, setBoards] = useState<Board[]>([
    { id: 'cloud', workspaceId: 'alpha', name: 'Dự án Cloud', archived: false },
    { id: 'marketing', workspaceId: 'beta', name: 'Marketing Beta', archived: false },
  ])
  const [lists, setLists] = useState<List[]>([
    { id: 'todo', boardId: 'cloud', name: 'Cần làm' },
    { id: 'doing', boardId: 'cloud', name: 'Đang làm' },
    { id: 'beta-todo', boardId: 'marketing', name: 'Cần làm' },
  ])
  const [cards, setCards] = useState<TaskCard[]>([
    { id: 'vpc', listId: 'todo', title: 'Thiết kế VPC', description: '2 AZ', dueDate: '', completed: false },
  ])
  const [attachments, setAttachments] = useState<Record<string, LocalAttachment[]>>({})
  const [collaboration, setCollaboration] = useState<Record<string, Collaboration>>({})
  const [selectedBoardId, setSelectedBoardId] = useState('')
  const workspace = workspaces.find((item) => item.id === workspaceId)
  const availableBoards = boards.filter((board) => board.workspaceId === workspaceId && !board.archived)
  const board = availableBoards.find((item) => item.id === selectedBoardId) ?? availableBoards[0]
  const boardLists = lists.filter((list) => list.boardId === board?.id)

  function addBoard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (!workspace?.canManage || !name) return
    const id = crypto.randomUUID()
    setBoards([...boards, { id, workspaceId, name, archived: false }])
    setSelectedBoardId(id)
    event.currentTarget.reset()
  }

  function addList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (!workspace?.canManage || !board || !name) return
    setLists([...lists, { id: crypto.randomUUID(), boardId: board.id, name }])
    event.currentTarget.reset()
  }

  function rename(event: FormEvent<HTMLFormElement>, update: (name: string) => void) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (workspace?.canManage && name) update(name)
  }

  function moveList(listId: string, direction: -1 | 1) {
    const index = boardLists.findIndex((list) => list.id === listId)
    const neighbor = boardLists[index + direction]
    if (!workspace?.canManage || index < 0 || !neighbor) return
    const list = boardLists[index]
    setLists((current) => current.map((item) => {
      if (item.id === list.id) return neighbor
      if (item.id === neighbor.id) return list
      return item
    }))
  }

  function saveCard(card: TaskCard) {
    if (!boardLists.some((list) => list.id === card.listId)) return
    setCards((current) => current.some((item) => item.id === card.id)
      ? current.map((item) => item.id === card.id ? card : item)
      : [...current, card])
  }

  return (
    <main className="task-board">
      <header>
        <h1>Quản lý công việc</h1>
        <p>Bản xem trước dùng dữ liệu mẫu. Thay đổi được lưu trong phiên hiện tại.</p>
      </header>
      <div className="task-toolbar">
        <label>Workspace
          <select value={workspaceId} onChange={(event) => {
            setWorkspaceId(event.target.value)
            setSelectedBoardId('')
          }}>
            {workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label>Board
          <select value={board?.id ?? ''} onChange={(event) => setSelectedBoardId(event.target.value)}>
            {!board && <option value="">Chưa có Board</option>}
            {availableBoards.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {board && workspace?.canManage && (
          <button onClick={() => setBoards(boards.map((item) => item.id === board.id ? { ...item, archived: true } : item))}>
            Lưu trữ Board
          </button>
        )}
      </div>
      {workspace?.canManage && (
        <div className="task-toolbar">
          <form onSubmit={addBoard}>
            <label>Tên Board mới <input name="name" required /></label>
            <button>Tạo Board</button>
          </form>
          {board && <form key={board.id} onSubmit={(event) => rename(event, (name) => {
            setBoards((current) => current.map((item) => item.id === board.id ? { ...item, name } : item))
          })}>
            <label>Tên Board hiện tại <input name="name" defaultValue={board.name} required /></label>
            <button>Đổi tên Board</button>
          </form>}
          {board && <form onSubmit={addList}>
            <label>Tên List mới <input name="name" required /></label>
            <button>Tạo List</button>
          </form>}
        </div>
      )}
      {!boardLists.length && <p>{board ? 'Board chưa có List.' : 'Workspace chưa có Board đang hoạt động.'}</p>}
      <div className="task-lists" key={board?.id}>
        {boardLists.map((list, index) => (
          <section key={list.id} className="task-list">
            <h2>{list.name}</h2>
            {workspace?.canManage && <form className="task-card-form" onSubmit={(event) => rename(event, (name) => {
              setLists((current) => current.map((item) => item.id === list.id ? { ...item, name } : item))
            })}>
              <label>Tên List <input name="name" defaultValue={list.name} required /></label>
              <button>Đổi tên List</button>
              <button type="button" disabled={index === 0} onClick={() => moveList(list.id, -1)}>Chuyển List sang trước</button>
              <button type="button" disabled={index === boardLists.length - 1} onClick={() => moveList(list.id, 1)}>Chuyển List sang sau</button>
            </form>}
            {cards.filter((card) => card.listId === list.id).map((card) => (
              <details key={card.id}>
                <summary>{card.completed ? '✓ ' : ''}{card.title}</summary>
                <CardForm card={card} lists={boardLists} onSave={saveCard} />
                <MockAttachments files={attachments[card.id] ?? []} onChange={(files) => {
                  setAttachments((current) => ({ ...current, [card.id]: files }))
                }} />
                <CardCollaboration value={collaboration[card.id]} onChange={(value) => {
                  setCollaboration((current) => ({ ...current, [card.id]: value }))
                }} />
                <button type="button" onClick={() => {
                  if (window.confirm('Xóa Card này?')) {
                    setCards((current) => current.filter((item) => item.id !== card.id))
                    setAttachments((current) => {
                      const remaining = { ...current }
                      delete remaining[card.id]
                      return remaining
                    })
                    setCollaboration((current) => {
                      const remaining = { ...current }
                      delete remaining[card.id]
                      return remaining
                    })
                  }
                }}>Xóa Card</button>
              </details>
            ))}
            <CardForm listId={list.id} onSave={saveCard} />
          </section>
        ))}
      </div>
    </main>
  )
}
