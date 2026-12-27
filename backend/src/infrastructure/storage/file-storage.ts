/** Where an uploaded file lives. Persisted on the MedicalFile document. */
export interface StoredFileRef {
  provider: 'cloudinary';
  publicId: string;
  resourceType: string;
  format: string;
  deliveryType: string;
  bytes: number;
}

export interface UploadInput {
  buffer: Buffer;
  /** Extension detected from the file content, for example "pdf". */
  extension: string;
}

export interface DownloadUrl {
  url: string;
  expiresAt: Date;
}

/**
 * Storage port for medical files. The Cloudinary implementation is used at runtime;
 * tests swap in an in-memory implementation.
 */
export abstract class FileStorage {
  abstract isConfigured(): boolean;
  abstract upload(input: UploadInput): Promise<StoredFileRef>;
  /** A short-lived URL; files are never publicly addressable. */
  abstract getDownloadUrl(
    file: StoredFileRef,
    ttlSeconds: number,
  ): Promise<DownloadUrl>;
  abstract delete(file: StoredFileRef): Promise<void>;
}
