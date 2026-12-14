import { useState } from 'react'
import type { FormEvent } from 'react'

export type Collaboration = {
  checklist: { id: string; text: string; checked: boolean }[]
  comments: { id: string; text: string }[]
}

type Props = {
  value?: Collaboration
  onChange: (value: Collaboration) => void
}

export function CardCollaboration({ value, onChange }: Props) {
  const { checklist, comments } = value ?? { checklist: [], comments: [] }
  const [editingComment, setEditingComment] = useState<string | null>(null)

  function submit(event: FormEvent<HTMLFormElement>, save: (text: string) => void) {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('text') ?? '').trim()
    if (!text) return
    event.currentTarget.reset()
    save(text)
  }

  return (
    <div className="task-card-form">
      <h3>Checklist</h3>
      {checklist.map((item) => (
        <div key={item.id}>
          <label><input type="checkbox" checked={item.checked} onChange={(event) => {
            onChange({ comments, checklist: checklist.map((entry) =>
              entry.id === item.id ? { ...entry, checked: event.target.checked } : entry) })
          }} /> {item.text}</label>
          <button type="button" onClick={() => onChange({
            comments, checklist: checklist.filter((entry) => entry.id !== item.id),
          })}>Xóa mục</button>
        </div>
      ))}
      <form onSubmit={(event) => submit(event, (text) => onChange({
        comments, checklist: [...checklist, { id: crypto.randomUUID(), text, checked: false }],
      }))}>
        <label>Mục mới <input name="text" required /></label>
        <button>Thêm mục</button>
      </form>
      <h3>Bình luận</h3>
      {comments.map((comment) => (
        <div key={comment.id}>
          {editingComment === comment.id ? (
            <form onSubmit={(event) => submit(event, (text) => {
              onChange({ checklist, comments: comments.map((entry) =>
                entry.id === comment.id ? { ...entry, text } : entry) })
              setEditingComment(null)
            })}>
              <label>Sửa bình luận <textarea name="text" defaultValue={comment.text} required /></label>
              <button>Lưu bình luận</button>
              <button type="button" onClick={() => setEditingComment(null)}>Hủy</button>
            </form>
          ) : <>
            <p>{comment.text}</p>
            <button type="button" onClick={() => setEditingComment(comment.id)}>Sửa bình luận</button>
            <button type="button" onClick={() => onChange({
              checklist, comments: comments.filter((entry) => entry.id !== comment.id),
            })}>Xóa bình luận</button>
          </>}
        </div>
      ))}
      <form onSubmit={(event) => submit(event, (text) => onChange({
        checklist, comments: [...comments, { id: crypto.randomUUID(), text }],
      }))}>
        <label>Bình luận mới <textarea name="text" required /></label>
        <button>Gửi bình luận</button>
      </form>
    </div>
  )
}
