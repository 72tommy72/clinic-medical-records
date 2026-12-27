import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { Readable } from 'stream';
import type { Env } from '../../config/env';
import {
  DownloadUrl,
  FileStorage,
  StoredFileRef,
  UploadInput,
} from './file-storage';

/**
 * Medical files are uploaded with delivery type "authenticated": neither the original
 * nor any transformed version has a public URL (unlike "private", whose derived
 * versions can be public), so a file can only be fetched through a signed, expiring
 * download URL. Files stored earlier keep the delivery type recorded with them.
 */
@Injectable()
export class CloudinaryFileStorage extends FileStorage {
  private readonly logger = new Logger(CloudinaryFileStorage.name);
  private readonly configured: boolean;
  private readonly folder: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    const cloudName = config.get('CLOUDINARY_CLOUD_NAME', { infer: true });
    const apiKey = config.get('CLOUDINARY_API_KEY', { infer: true });
    const apiSecret = config.get('CLOUDINARY_API_SECRET', { infer: true });
    this.folder = config.get('CLOUDINARY_FOLDER', { infer: true });
    this.configured = Boolean(cloudName && apiKey && apiSecret);
    if (this.configured) {
      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
        secure: true,
      });
    }
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async upload(input: UploadInput): Promise<StoredFileRef> {
    this.assertConfigured();
    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: this.folder,
          resource_type: 'auto',
          type: 'authenticated',
          format: input.extension,
        },
        (error, response) => {
          if (error || !response)
            return reject(
              new Error(
                error?.message ?? 'Empty upload response from Cloudinary',
              ),
            );
          resolve(response);
        },
      );
      Readable.from(input.buffer).pipe(stream);
    });
    return {
      provider: 'cloudinary',
      publicId: result.public_id,
      resourceType: result.resource_type,
      format: result.format ?? input.extension,
      deliveryType: result.type ?? 'authenticated',
      bytes: result.bytes,
    };
  }

  getDownloadUrl(
    file: StoredFileRef,
    ttlSeconds: number,
  ): Promise<DownloadUrl> {
    this.assertConfigured();
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const url = cloudinary.utils.private_download_url(
      file.publicId,
      file.format,
      {
        resource_type: file.resourceType,
        type: file.deliveryType,
        expires_at: Math.floor(expiresAt.getTime() / 1000),
      },
    );
    return Promise.resolve({ url, expiresAt });
  }

  async delete(file: StoredFileRef): Promise<void> {
    this.assertConfigured();
    const result = (await cloudinary.uploader.destroy(file.publicId, {
      resource_type: file.resourceType,
      type: file.deliveryType,
      invalidate: true,
    })) as { result?: string };
    if (result.result !== 'ok' && result.result !== 'not found') {
      this.logger.warn(
        `Cloudinary destroy returned "${result.result}" for ${file.publicId}`,
      );
    }
  }

  private assertConfigured(): void {
    if (!this.configured) {
      throw new ServiceUnavailableException('File storage is not configured');
    }
  }
}
