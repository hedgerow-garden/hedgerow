/**
 * A member's role on one property, which every area checks before it reads or
 * changes the property (principle V). The API passes the membership
 * repository; areas depend only on this port (ADR 0057, decision 6).
 */
export interface MembershipReader {
  /**
   * @returns The member's role (`owner`, `collaborator`, or `viewer`); `null`
   *   when the user is not a member, which callers treat as "not found".
   */
  get(gardenId: string, userId: string): Promise<{ role: string } | null>;
}
