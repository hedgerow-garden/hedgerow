import { HttpErrorResponse } from '@angular/common/http';

/** No response at all: offline, or the server could not be reached. */
export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return err instanceof HttpErrorResponse && err.status === 0;
}
