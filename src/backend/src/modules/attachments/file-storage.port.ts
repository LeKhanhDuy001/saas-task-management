import { isUUID } from 'class-validator';

export const FILE_STORAGE = Symbol('FILE_STORAGE');
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function attachmentKey(workspaceId: string, cardId: string, id: string): string {
  if (![workspaceId, cardId].every((value) => isUUID(value)) || !isUUID(id)) {
    throw new Error('Invalid attachment identity');
  }
  return `workspaces/${workspaceId.toLowerCase()}/cards/${cardId.toLowerCase()}/${id.toLowerCase()}`;
}

export function attachmentId(key: string): string {
  const parts = key.split('/');
  if (parts.length !== 5 || parts[0] !== 'workspaces' || parts[2] !== 'cards'
    || ![parts[1], parts[3], parts[4]].every((value) => isUUID(value))) {
    throw new Error('Invalid attachment storage key');
  }
  return parts[4].toLowerCase();
}

export interface FileStoragePort {
  // Upload is provisional until finalize succeeds and the database transaction commits.
  put(key: string, bytes: Buffer): Promise<void>;
  size(key: string): Promise<number | undefined>;
  finalize(key: string, expectedBytes: number): Promise<void>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}
