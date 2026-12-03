import { HttpError } from '../lib/http-error.js';

// Must be used after requireWorker — checks the worker has the INSTRUCTOR role.
export function requireInstructor(request, _response, next) {
  if (request.worker?.role !== 'INSTRUCTOR') {
    return next(new HttpError(403, 'Instructor access is required.'));
  }
  return next();
}
