import { Module } from '@nestjs/common';
import { DataEncryption } from './data-encryption.service';
import { PasswordService } from './password.service';
import { SecretHasher } from './secret-hasher.service';

@Module({
  providers: [PasswordService, SecretHasher, DataEncryption],
  exports: [PasswordService, SecretHasher, DataEncryption],
})
export class SecurityModule {}
