import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { TaskIcon } from './TaskIcon'

type Props = {
  title: string
  children: ReactNode
  onClose: () => void
}

export function TaskDialog({ title, children, onClose }: Props) {
  const headingId = useId()
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="task-dialog"
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="task-dialog-header">
        <h2 id={headingId}>{title}</h2>
        <button type="button" className="task-icon-button" onClick={onClose} aria-label="Đóng">
          <TaskIcon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
