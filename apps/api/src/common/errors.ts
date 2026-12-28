import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ScopeError } from '@mos/shared';

// Business errors that carry a machine-readable code, mirroring the v1
// err(msg, status, code) shape (apps/api/src/validation). The code is kept
// on the exception so controllers can surface it without leaking a stack.
export class DomainError extends HttpException {
  constructor(
    message: string,
    status: number,
    public readonly code: string,
  ) {
    super({ statusCode: status, message, code }, status);
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST'): DomainError =>
  new DomainError(message, 400, code);

export const invalidState = (message: string): DomainError =>
  new DomainError(message, 409, 'INVALID_STATE');

export const duplicateCode = (message: string): DomainError =>
  new DomainError(message, 409, 'DUPLICATE_CODE');

export const insufficientStock = (message: string): DomainError =>
  new DomainError(message, 422, 'INSUFFICIENT_STOCK');

export const noReleasedBom = (message: string): DomainError =>
  new DomainError(message, 422, 'NO_RELEASED_BOM');

export const notFound = (message: string): NotFoundException => new NotFoundException(message);
export const forbidden = (message: string): ForbiddenException => new ForbiddenException(message);
export const conflict = (message: string): ConflictException => new ConflictException(message);
export const unprocessable = (message: string): UnprocessableEntityException =>
  new UnprocessableEntityException(message);

// ScopeError from @mos/shared carries its own status/code; convert it at
// the boundary so HTTP layers see the same 403s as the v1 auth.js helpers.
export function throwScopeError(err: ScopeError): never {
  if (err.status === 403) throw forbidden(err.message);
  throw new DomainError(err.message, err.status, err.code);
}

export function guardScope<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ScopeError) throwScopeError(err);
    throw err;
  }
}
