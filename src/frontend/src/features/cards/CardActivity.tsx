import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { apiRequest } from '../../lib/api-client'
import type { Workspace, WorkspaceMember } from '../workspaces/api/workspaces.api'

type Detail = {
  members: { userId: string }[]
  labels: { label: { id: string; name: string } }[]
  checklists: {
    id: string
    title: string
    items: { id: string; content: string; isChecked: boolean }[]
  }[]
  comments: { id: string; userId: string; content: string; createdAt: string }[]
  attachments: { id: string; fileName: string; uploadedBy: string }[]
}

function TextAction({ name, action, initial = '', multiline = false }: {
  name: string
  initial?: string
  multiline?: boolean
  action: (text: string) => Promise<boolean>
}) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const value = String(new FormData(form).get('value') ?? '').trim()
    if (value && await action(value)) form.reset()
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="task-inline-form">
      {multiline ? (
        <textarea
          name="value"
          aria-label={name}
          placeholder={name}
          defaultValue={initial}
          rows={4}
          required
          style={{
            width: '100%',
            minWidth: 0,
            resize: 'vertical',
            border: '1px solid #d1d5db',
            borderRadius: '8px',
            padding: '12px',
            font: 'inherit',
            lineHeight: 1.5,
          }}
        />
      ) : (
        <input
          name="value"
          aria-label={name}
          placeholder={name}
          defaultValue={initial}
          required
        />
      )}
      <button className="task-button">{name}</button>
    </form>
  )
}

type Props = {
  cardId: string
  workspace: Workspace
  members: WorkspaceMember[]
  userId: string
  readOnly: boolean
  onMemberIdsChange?: (ids: string[]) => void
}

export function CardActivity({ cardId, workspace, members, userId, readOnly, onMemberIdsChange }: Props) {
  const path = `/workspaces/${workspace.id}/cards/${cardId}`
  const [detail, setDetail] = useState<Detail>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState('')
  const [revision, refresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    apiRequest<Detail>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setDetail(data)
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setError(cause.message)
    })
    return () => controller.abort()
  }, [path, revision])

  async function act(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      const updated = await apiRequest<Detail>(path)
      setDetail(updated)
      onMemberIdsChange?.(updated.members.map((member) => member.userId))
      setEditing('')
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Lỗi cập nhật công việc')
      return false
    } finally {
      setBusy(false)
    }
  }

  function write(method: string, route: string, body?: object) {
    return act(() => apiRequest(path + '/' + route, { method, body: JSON.stringify(body) }))
  }

  async function upload(file: File) {
    await act(async () => {
      const ticket = await apiRequest<{ uploadUrl: string; token: string }>(
        path + '/attachments/presign', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name, fileSize: file.size, contentType: file.type,
          }),
        },
      )
      const result = await fetch(ticket.uploadUrl, {
        method: 'PUT', headers: { 'Content-Type': file.type }, body: file,
      })
      if (!result.ok) throw new Error('Tải tệp lên thất bại')
      await apiRequest(path + '/attachments/confirm', {
        method: 'POST', body: JSON.stringify({ token: ticket.token }),
      })
    })
  }

  async function download(id: string, name: string) {
    try {
      const { downloadUrl } = await apiRequest<{ downloadUrl: string }>(
        path + '/attachments/' + id + '/download',
      )
      const link = document.createElement('a')
      link.href = downloadUrl
      link.download = name
      link.click()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tải tệp thất bại')
    }
  }

  return (
    <fieldset className="task-detail-section" disabled={busy}>
      {error && <div role="alert" className="task-alert">{error} <button type="button" className="task-button" onClick={() => refresh((n) => n + 1)}>Thử lại</button></div>}
      {detail && <>
        <h3>Người phụ trách</h3>
        {members.map((member) => {
          const checked = detail.members.some((item) => item.userId === member.id)
          return <label key={member.id} className="task-checkbox">
            <input type="checkbox" checked={checked} disabled={readOnly || workspace.role === 'MEMBER'}
              onChange={() => void write(checked ? 'DELETE' : 'PUT', 'members/' + member.id)} />
            {member.fullName}
          </label>
        })}
        <h3>Nhãn</h3>
        {detail.labels.map(({ label }) => <div key={label.id}>
          {label.name}{' '}
          {!readOnly && <button onClick={() => void write('DELETE', 'labels/' + label.id)}>Gỡ nhãn</button>}
        </div>)}
        {!readOnly && <TextAction name="Gắn nhãn" action={(name) => write('POST', 'labels', { name })} />}
        <h3>Checklist</h3>
        {detail.checklists.map((list) => <section key={list.id} className="task-detail-section">
          <h4>{list.title}</h4>
          {list.items.map((item) => <div key={item.id} className="task-detail-item">
            <label className="task-checkbox">
              <input type="checkbox" checked={item.isChecked} disabled={readOnly}
                onChange={() => void write('PATCH', 'checklist-items/' + item.id,
                  { isChecked: !item.isChecked })} />
              {item.content}
            </label>
            {!readOnly && <button onClick={() => void write('DELETE', 'checklist-items/' + item.id)}>Xóa mục</button>}
          </div>)}
          {!readOnly && <TextAction name="Thêm mục" action={(content) =>
            write('POST', 'checklists/' + list.id + '/items', { content })} />}
        </section>)}
        {!readOnly && <TextAction name="Tạo checklist" action={(title) => write('POST', 'checklists', { title })} />}
        <h3>Bình luận</h3>
        {detail.comments.map((entry) => <div key={entry.id} className="task-detail-item">
          <div>
            <small>{members.find((member) => member.id === entry.userId)?.fullName ?? 'Thành viên'} · {new Date(entry.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</small>
            {editing === entry.id ? <TextAction name="Lưu bình luận" initial={entry.content} multiline
              action={(content) => write('PATCH', 'comments/' + entry.id, { content })} />
              : <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{entry.content}</p>}
          </div>
          {!readOnly && entry.userId === userId && <>
            <button onClick={() => setEditing(editing === entry.id ? '' : entry.id)}>
              {editing === entry.id ? 'Hủy' : 'Sửa'}
            </button>
            <button onClick={() => void write('DELETE', 'comments/' + entry.id)}>Xóa</button>
          </>}
        </div>)}
        {!readOnly && <TextAction name="Gửi bình luận" multiline action={(content) => write('POST', 'comments', { content })} />}
        <h3>Tệp đính kèm</h3>
        {detail.attachments.map((file) => <div key={file.id} className="task-detail-item">
          <button onClick={() => void download(file.id, file.fileName)}>{file.fileName}</button>
          {!readOnly && (file.uploadedBy === userId || workspace.role !== 'MEMBER') &&
            <button onClick={() => void write('DELETE', 'attachments/' + file.id)}>Gỡ tệp</button>}
        </div>)}
        {!readOnly && <label className="task-field">Thêm tệp (tối đa 10 MB)
          <input type="file" accept="image/png,image/jpeg,application/pdf,text/plain"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) void upload(file)
            }} />
        </label>}
      </>}
    </fieldset>
  )
}
