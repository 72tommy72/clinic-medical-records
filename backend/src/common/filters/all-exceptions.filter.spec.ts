import {
  ArgumentsHost,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { Error as MongooseError, mongo } from 'mongoose';
import { AllExceptionsFilter } from './all-exceptions.filter';

function run(exception: unknown) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({
        url: '/api/v1/x',
        originalUrl: '/api/v1/x',
        id: 'req-1',
      }),
    }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return {
    status: status.mock.calls[0][0] as number,
    body: json.mock.calls[0][0] as Record<string, unknown>,
  };
}

describe('AllExceptionsFilter', () => {
  it('keeps HTTP exceptions and their messages', () => {
    const { status, body } = run(new ForbiddenException('Nope'));
    expect(status).toBe(403);
    expect(body).toMatchObject({
      statusCode: 403,
      error: 'Forbidden',
      message: 'Nope',
      path: '/api/v1/x',
      requestId: 'req-1',
    });
  });

  it('keeps validation message arrays', () => {
    const { body } = run(
      new BadRequestException(['a must be a string', 'b is required']),
    );
    expect(body.message).toEqual(['a must be a string', 'b is required']);
  });

  it('maps an invalid ObjectId (CastError) to 400', () => {
    const err = new MongooseError.CastError('ObjectId', 'nope', '_id');
    expect(run(err)).toMatchObject({
      status: 400,
      body: { message: 'Invalid value for _id' },
    });
  });

  it('maps schema validation errors to 400 with every message', () => {
    const err = new MongooseError.ValidationError();
    err.addError(
      'name',
      new MongooseError.ValidatorError({
        message: 'name is too short',
        path: 'name',
      }),
    );
    expect(run(err)).toMatchObject({
      status: 400,
      body: { message: ['name is too short'] },
    });
  });

  it('maps duplicate keys to 409 naming the field', () => {
    const err = new mongo.MongoServerError({
      message: 'E11000',
      code: 11000,
      keyValue: { email: 'a@b.c' },
    });
    expect(run(err)).toMatchObject({
      status: 409,
      body: { message: 'A record with this email already exists' },
    });
  });

  it('hides unexpected errors behind a generic 500', () => {
    const { status, body } = run(new Error('database password is hunter2'));
    expect(status).toBe(500);
    expect(body.message).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('hunter2');
  });

  it('turns body-parser failures into 400', () => {
    expect(run({ status: 400, type: 'entity.parse.failed' })).toMatchObject({
      status: 400,
      body: { message: 'Malformed JSON body' },
    });
  });
});
