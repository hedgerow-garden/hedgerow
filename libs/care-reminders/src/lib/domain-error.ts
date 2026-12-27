import { domainError } from '@hedgerow/shared-types';

export { domainError };

export const CARE_ERRORS = {
  gardenNotFound: () => domainError('NOT_FOUND', 'Garden not found'),
  plantingNotFound: () => domainError('NOT_FOUND', 'Planting not found'),
  pestNotFound: () => domainError('NOT_FOUND', 'Pest not found'),
  dateRequired: () => domainError('VALIDATION_ERROR', 'Date must be YYYY-MM-DD'),
  careKindRequired: () => domainError('VALIDATION_ERROR', 'Care kind is required'),
  viewerReminders: () => domainError('FORBIDDEN', 'Viewers cannot update reminders'),
  bedNotFound: () => domainError('NOT_FOUND', 'Bed not found'),
  viewerCovers: () => domainError('FORBIDDEN', 'Viewers cannot mark a bed covered'),
  viewerAssigns: () => domainError('FORBIDDEN', 'Viewers cannot choose who looks after a bed'),
  assigneeNotMember: () => domainError('VALIDATION_ERROR', 'Choose a member of this property'),
} as const;
