import { domainError } from './domain-error';
import type { GardenRole } from './garden';

/** What a member wants to do with a property. */
export type GardenAccess = 'view' | 'edit' | 'own';

const ALLOWED: Record<GardenAccess, readonly GardenRole[]> = {
  view: ['owner', 'collaborator', 'viewer'],
  edit: ['owner', 'collaborator'],
  own: ['owner'],
};

/** Whether a role may do this; an unknown role may do nothing. */
export function roleAllows(role: string, access: GardenAccess): boolean {
  return (ALLOWED[access] as readonly string[]).includes(role);
}

/**
 * The one permission check (principle V).
 *
 * @param membership - The member's row for the property; null or undefined for a non-member.
 * @param refused - Builds the error for a member whose role falls short.
 * @returns The membership, for the caller to use.
 * @throws A `NOT_FOUND` domain error, "Garden not found", for a non-member, so
 *   a property's existence does not leak; `refused()` when the role falls short.
 */
export function gardenAccess<M extends { role: string }>(
  membership: M | null | undefined,
  access: GardenAccess,
  refused: () => Error,
): M {
  if (!membership) throw domainError('NOT_FOUND', 'Garden not found');
  if (!roleAllows(membership.role, access)) throw refused();
  return membership;
}
