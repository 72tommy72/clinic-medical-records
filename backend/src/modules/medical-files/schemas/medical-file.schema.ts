import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';
import { SoftDeletable } from '../../../common/mongo/soft-delete';

export type MedicalFileDocument = HydratedDocument<MedicalFile>;

@Schema({ _id: false })
export class StoredFile {
  @Prop({ type: String, enum: ['cloudinary'], required: true })
  provider!: 'cloudinary';

  @Prop({ required: true })
  publicId!: string;

  @Prop({ required: true })
  resourceType!: string;

  @Prop({ required: true })
  format!: string;

  @Prop({ required: true })
  deliveryType!: string;

  @Prop({ required: true })
  bytes!: number;
}

@Schema({ timestamps: true, collection: 'medicalfiles' })
export class MedicalFile extends SoftDeletable {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', required: true })
  patient!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'MedicalVisit', required: true })
  visit!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  uploadedBy!: Types.ObjectId;

  /** Detected from the file's content, not from the client's MIME type. */
  @Prop({ type: String, enum: ['pdf', 'image'], required: true })
  kind!: 'pdf' | 'image';

  @Prop({ required: true })
  mimeType!: string;

  @Prop({ required: true, maxlength: 200 })
  originalName!: string;

  @Prop({ required: true })
  sizeBytes!: number;

  /** For example "Blood test, March". */
  @Prop({ type: String, trim: true, maxlength: 200, default: null })
  description!: string | null;

  /**
   * A result file of a lab or imaging order that isn't complete yet: hidden from the
   * patient, like the results themselves, until the order completes.
   */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'DiagnosticOrder', default: null })
  heldForOrder!: Types.ObjectId | null;

  /** Private storage location; never exposed directly — see GET /medical-files/:id/download. */
  @Prop({ type: StoredFile, required: true })
  storage!: StoredFile;

  createdAt!: Date;
  updatedAt!: Date;
}

export const MedicalFileSchema = SchemaFactory.createForClass(MedicalFile);
MedicalFileSchema.index({ patient: 1, createdAt: -1 });
MedicalFileSchema.index({ visit: 1 });
MedicalFileSchema.index({ heldForOrder: 1 });
