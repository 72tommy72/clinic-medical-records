import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { isValidObjectId } from '../mongo/object-id';

/** Rejects malformed ids with 400 before they reach Mongoose (which would throw a CastError). */
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!isValidObjectId(value)) {
      throw new BadRequestException('Invalid id');
    }
    return value;
  }
}
