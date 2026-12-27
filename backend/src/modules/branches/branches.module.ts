import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditModule } from '../audit/audit.module';
import { BranchesService } from './branches.service';
import { Branch, BranchSchema } from './schemas/branch.schema';

/** Clinic locations (no HTTP; routes live in the clinic module). */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Branch.name, schema: BranchSchema }]),
    AuditModule,
  ],
  providers: [BranchesService],
  exports: [BranchesService],
})
export class BranchesModule {}
