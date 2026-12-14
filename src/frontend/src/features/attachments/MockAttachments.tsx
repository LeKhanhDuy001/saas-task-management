import { useState } from 'react'

export type LocalAttachment = { id: string; file: File }

export function MockAttachments({ files, onChange }: {
  files: LocalAttachment[]
  onChange: (files: LocalAttachment[]) => void
}) {
  const [error, setError] = useState('')

  function download(file: File) {
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="task-card-form">
      <h3>Tệp đính kèm</h3>
      {files.map(({ id, file }) => (
        <div key={id}>
          <button type="button" onClick={() => download(file)}>Tải xuống {file.name}</button>
          <button type="button" onClick={() => onChange(files.filter((item) => item.id !== id))}>Gỡ tệp</button>
        </div>
      ))}
      <label>Thêm tệp mẫu (tối đa 10 MB)
        <input type="file" onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file) return
          if (file.size > 10 * 1024 * 1024) {
            setError('Tệp vượt quá giới hạn 10 MB.')
            return
          }
          setError('')
          onChange([...files, { id: crypto.randomUUID(), file }])
        }} />
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
