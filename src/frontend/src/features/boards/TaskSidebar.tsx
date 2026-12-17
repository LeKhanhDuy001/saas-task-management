import { workspaces } from './task-data'
import { TaskIcon } from './TaskIcon'

type Props = {
  workspaceId: string
  archived: boolean
  archiveAvailable: boolean
  overdue: boolean
  onWorkspaceChange: (id: string) => void
  onShowTasks: () => void
  onShowProjects: () => void
  onShowOverdue: () => void
  onShowArchive: () => void
}

export function TaskSidebar({
  workspaceId,
  archived,
  archiveAvailable,
  overdue,
  onWorkspaceChange,
  onShowTasks,
  onShowProjects,
  onShowOverdue,
  onShowArchive,
}: Props) {
  return (
    <aside className="task-sidebar">
      <nav aria-label="Điều hướng công việc">
        <button
          type="button"
          aria-current={!archived && !overdue ? 'page' : undefined}
          onClick={onShowTasks}
        >
          <TaskIcon name="tasks" />
          Công việc
        </button>
        <button type="button" onClick={onShowProjects}>
          <TaskIcon name="folder" />
          Dự án
        </button>
        <button type="button" aria-pressed={overdue} onClick={onShowOverdue}>
          <TaskIcon name="calendar" />
          Quá hạn
        </button>
        <button
          type="button"
          disabled={!archiveAvailable}
          aria-current={archived && !overdue ? 'page' : undefined}
          onClick={onShowArchive}
        >
          <TaskIcon name="archive" />
          Lưu trữ
        </button>
      </nav>

      <label className="task-workspace">
        <span>Không gian làm việc</span>
        <span className="task-select">
          <select value={workspaceId} onChange={(event) => onWorkspaceChange(event.target.value)}>
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
            ))}
          </select>
          <TaskIcon name="chevron" />
        </span>
      </label>
    </aside>
  )
}
