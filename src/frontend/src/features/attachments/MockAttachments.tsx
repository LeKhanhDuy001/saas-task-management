import { useState } from 'react'
import type { ChangeEvent } from 'react'

export type LocalAttachment = { id: string; file: File }

type Props = {
  files: LocalAttachment[]
  onChange: (files: LocalAttachment[]) => void
  readOnly: boolean
}

export function MockAttachments({ files, onChange, readOnly }: Props) {
  const [error, setError] = useState('')

  function download(file: File) {
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function addFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || readOnly) return

    if (file.size > 10 * 1024 * 1024) {
      setError('Tệp vượt quá giới hạn 10 MB.')
      return
    }

    setError('')
    onChange([...files, { id: crypto.randomUUID(), file }])
  }

  if (readOnly && !files.length) return null

  return (
    <section className="task-detail-section">
      <h3>Tệp đính kèm</h3>
      {files.map(({ id, file }) => (
        <div key={id} className="task-detail-item">
          <button type="button" className="task-button" onClick={() => download(file)}>
            Tải xuống {file.name}
          </button>
          {!readOnly && (
            <button
              type="button"
              className="task-button"
              onClick={() => onChange(files.filter((item) => item.id !== id))}
            >
              Gỡ tệp
            </button>
          )}
        </div>
      ))}
      {!readOnly && (
        <label className="task-field">
          Thêm tệp mẫu (tối đa 10 MB)
          <input type="file" onChange={addFile} />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
