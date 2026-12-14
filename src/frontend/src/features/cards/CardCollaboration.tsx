import { useState } from 'react'
import type { FormEvent } from 'react'

export type Collaboration = {
  checklist: { id: string; text: string; checked: boolean }[]
  comments: { id: string; text: string }[]
}

type Props = {
  value?: Collaboration
  onChange: (value: Collaboration) => void
  readOnly: boolean
}

export function CardCollaboration({ value, onChange, readOnly }: Props) {
  const { checklist, comments } = value ?? { checklist: [], comments: [] }
  const [editingComment, setEditingComment] = useState<string | null>(null)

  function submit(event: FormEvent<HTMLFormElement>, save: (text: string) => void) {
    event.preventDefault()
    if (readOnly) return
    const text = String(new FormData(event.currentTarget).get('text') ?? '').trim()
    if (!text) return
    event.currentTarget.reset()
    save(text)
  }

  function toggleItem(id: string, checked: boolean) {
    onChange({
      comments,
      checklist: checklist.map((item) => item.id === id ? { ...item, checked } : item),
    })
  }

  function addItem(text: string) {
    onChange({
      comments,
      checklist: [...checklist, { id: crypto.randomUUID(), text, checked: false }],
    })
  }

  function editComment(id: string, text: string) {
    onChange({
      checklist,
      comments: comments.map((item) => item.id === id ? { ...item, text } : item),
    })
    setEditingComment(null)
  }

  function addComment(text: string) {
    onChange({ checklist, comments: [...comments, { id: crypto.randomUUID(), text }] })
  }

  return (
    <>
      {(checklist.length > 0 || !readOnly) && (
        <section className="task-detail-section">
          <h3>Checklist</h3>
          {checklist.map((item) => (
            <div key={item.id} className="task-detail-item">
              <label className="task-checkbox">
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled={readOnly}
                  onChange={(event) => toggleItem(item.id, event.target.checked)}
                />
                {item.text}
              </label>
              {!readOnly && (
                <button
                  type="button"
                  className="task-button"
                  onClick={() => onChange({
                    comments,
                    checklist: checklist.filter((entry) => entry.id !== item.id),
                  })}
                >
                  Xóa mục
                </button>
              )}
            </div>
          ))}
          {!readOnly && (
            <form className="task-inline-form" onSubmit={(event) => submit(event, addItem)}>
              <input name="text" aria-label="Mục mới" placeholder="Mục mới" required />
              <button className="task-button">Thêm mục</button>
            </form>
          )}
        </section>
      )}

      {(comments.length > 0 || !readOnly) && (
        <section className="task-detail-section">
          <h3>Bình luận</h3>
          {comments.map((comment) => (
            <div key={comment.id}>
              {!readOnly && editingComment === comment.id ? (
                <form
                  className="task-card-form"
                  onSubmit={(event) => submit(event, (text) => editComment(comment.id, text))}
                >
                  <textarea
                    name="text"
                    aria-label="Sửa bình luận"
                    defaultValue={comment.text}
                    required
                  />
                  <div className="task-form-actions">
                    <button
                      type="button"
                      className="task-button"
                      onClick={() => setEditingComment(null)}
                    >
                      Hủy
                    </button>
                    <button className="task-button task-button-primary">Lưu bình luận</button>
                  </div>
                </form>
              ) : (
                <div className="task-detail-item">
                  <p>{comment.text}</p>
                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        className="task-button"
                        onClick={() => setEditingComment(comment.id)}
                      >
                        Sửa bình luận
                      </button>
                      <button
                        type="button"
                        className="task-button"
                        onClick={() => onChange({
                          checklist,
                          comments: comments.filter((item) => item.id !== comment.id),
                        })}
                      >
                        Xóa bình luận
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          {!readOnly && (
            <form className="task-card-form" onSubmit={(event) => submit(event, addComment)}>
              <textarea
                name="text"
                aria-label="Bình luận mới"
                placeholder="Bình luận mới"
                required
              />
              <div className="task-form-actions">
                <button className="task-button">Gửi bình luận</button>
              </div>
            </form>
          )}
        </section>
      )}
    </>
  )
}
