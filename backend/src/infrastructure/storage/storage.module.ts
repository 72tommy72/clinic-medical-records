import { Module } from '@nestjs/common';
import { CloudinaryFileStorage } from './cloudinary-file-storage';
import { FileStorage } from './file-storage';

@Module({
  providers: [{ provide: FileStorage, useClass: CloudinaryFileStorage }],
  exports: [FileStorage],
})
export class StorageModule {}
