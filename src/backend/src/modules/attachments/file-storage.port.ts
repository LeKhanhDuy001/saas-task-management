export const FILE_STORAGE = Symbol('FILE_STORAGE');

export interface FileStoragePort {
  put(id: string, bytes: Buffer): Promise<void>;
  size(id: string): Promise<number | undefined>;
  read(id: string): Promise<Buffer>;
  remove(id: string): Promise<void>;
}
