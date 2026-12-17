import { MockAttachments } from '../attachments/MockAttachments'
import type { LocalAttachment } from '../attachments/MockAttachments'
import { formatDueDate } from '../boards/task-data'
import type { TaskCard, TaskDraft, TaskList } from '../boards/task-data'
import { TaskDialog } from '../boards/TaskDialog'
import { CardCollaboration } from './CardCollaboration'
import type { Collaboration } from './CardCollaboration'
import { CardForm } from './CardForm'

export type TaskDetails = {
  files?: LocalAttachment[]
  collaboration?: Collaboration
}

type Props = {
  card?: TaskCard
  lists: TaskList[]
  preferredListId: string
  people: string[]
  editable: boolean
  details?: TaskDetails
  onSave: (card: TaskDraft) => void
  onClose: () => void
  onDelete: (id: string) => void
  onUpdateDetails: (id: string, details: TaskDetails) => void
}

export function TaskEditor({
  card,
  lists,
  preferredListId,
  people,
  editable,
  details,
  onSave,
  onClose,
  onDelete,
  onUpdateDetails,
}: Props) {
  const title = card ? `#${card.number} ${card.title}` : 'Tạo công việc'
  const status = lists.find((list) => list.id === card?.listId)

  return (
    <TaskDialog title={title} onClose={onClose}>
      {editable ? (
        <CardForm
          card={card}
          lists={lists}
          preferredListId={preferredListId}
          people={people}
          onSave={onSave}
          onClose={onClose}
        />
      ) : card && (
        <dl className="task-readonly">
          {card.description && <div><dt>Mô tả</dt><dd>{card.description}</dd></div>}
          <div><dt>Trạng thái</dt><dd>{status?.name}</dd></div>
          <div><dt>Người phụ trách</dt><dd>{card.assignee || 'Chưa gán'}</dd></div>
          {card.dueDate && <div><dt>Hạn chót</dt><dd>{formatDueDate(card.dueDate)}</dd></div>}
        </dl>
      )}

      {card && (
        <>
          <MockAttachments
            files={details?.files ?? []}
            readOnly={!editable}
            onChange={(files) => onUpdateDetails(card.id, { files })}
          />
          <CardCollaboration
            value={details?.collaboration}
            readOnly={!editable}
            onChange={(collaboration) => onUpdateDetails(card.id, { collaboration })}
          />
          {editable && (
            <div className="task-form-actions">
              <button
                type="button"
                className="task-button task-button-danger"
                onClick={() => onDelete(card.id)}
              >
                Xóa công việc
              </button>
            </div>
          )}
        </>
      )}
    </TaskDialog>
  )
}
