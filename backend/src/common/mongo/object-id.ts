import { Types } from 'mongoose';

/** True only for 24-character hex strings (Types.ObjectId.isValid also accepts 12-byte strings). */
export function isValidObjectId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-f\d]{24}$/i.test(value) &&
    Types.ObjectId.isValid(value)
  );
}

export function toObjectId(value: string | Types.ObjectId): Types.ObjectId {
  return typeof value === 'string' ? new Types.ObjectId(value) : value;
}

/** Stringifies an ObjectId-like value (lean documents keep ObjectId instances). */
export function idOf(
  value: { toString(): string } | null | undefined,
): string | undefined {
  return value === null || value === undefined ? undefined : value.toString();
}
