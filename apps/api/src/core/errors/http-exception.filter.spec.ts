jest.mock('@sentry/nestjs', () => ({
  captureException: jest.fn(),
}));

import {
  type ArgumentsHost,
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';

import { ForbiddenError, NotFoundError } from './app-errors';
import { HttpExceptionFilter } from './http-exception.filter';

function run(exception: unknown): { status: jest.Mock; json: jest.Mock } {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }) }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(exception, host);
  return { status, json };
}

describe('HttpExceptionFilter and Sentry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports an unexpected Error and answers 500', () => {
    const error = new Error('boom');
    const { status } = run(error);
    expect(status).toHaveBeenCalledWith(500);
    expect(Sentry.captureException).toHaveBeenCalledWith(error);
  });

  it('reports a plain Error without a status', () => {
    run(new Error('no status'));
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('answers 400 and does not report a malformed JSON body error', () => {
    const { status, json } = run(Object.assign(new SyntaxError('Unexpected token'), { status: 400 }));
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'INVALID_REQUEST',
        message: 'The request could not be processed',
        details: {},
      },
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('keeps the status of another plain 4xx error (statusCode field)', () => {
    const { status } = run(Object.assign(new Error('unsupported charset'), { statusCode: 415 }));
    expect(status).toHaveBeenCalledWith(415);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports an HttpException with a 5xx status', () => {
    run(new InternalServerErrorException());
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['AppError 404', new NotFoundError('Order')],
    ['AppError 403', new ForbiddenError('no')],
    ['HttpException 400', new BadRequestException('bad')],
    ['body too large', Object.assign(new Error('too large'), { status: 413 })],
  ])('does not report %s', (_name, exception) => {
    run(exception);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
