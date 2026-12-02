/**
 * Who an opportunity can be given to (owner, Dec 2, 2026, of the audit's dead ends: "19. go but
 * it should be technicians only not others who have a tech check with other roles").
 *
 * The Assignee box offered every user, so an opportunity could be handed to a technician-only
 * login: a person who works from My tickets, cannot open the customer, and has the opportunity
 * on none of their pages. It then sat with somebody who could not see it.
 *
 * Left out are ONLY the technician-only people: the same test the site uses everywhere for
 * "works in the ticket workflow only" (access.ts isFieldOnly: a plain user ticked Technician
 * whose pages go no further than Service and Inventory). An admin, a manager, or an office or
 * sales person who is also ticked Technician stays in the list. An opportunity already with a
 * technician-only person keeps showing that person, so it can be handed to somebody else; the
 * server refuses only a NEW assignment to one.
 *
 * Pure: the screens and the server ask the same rule.
 */
import { type AccessLike, isFieldOnly } from "@/lib/access";

/** A person in the Assignee list, with whether they are technician-only. */
export interface AssigneePerson {
  id: string;
  name: string;
  /** A technician-only login (isFieldOnly): never offered for an opportunity. */
  field_only?: boolean | undefined;
}

/** The ids of the technician-only people among these profiles. */
export function fieldOnlyIdsOf(profiles: ReadonlyArray<AccessLike & { id: string }>): Set<string> {
  return new Set(profiles.filter((p) => isFieldOnly(p)).map((p) => p.id));
}

/** The people an opportunity can be given to: everyone but the technician-only. */
export function opportunityAssignees<T extends AssigneePerson>(people: readonly T[]): T[] {
  return people.filter((p) => !p.field_only);
}

/** The server's one sentence, and the screen's when the server says it. */
export const technicianNotAssignable = (name: string | null | undefined): string =>
  `${(name ?? "").trim() || "This person"} is a technician and cannot see opportunities, so it cannot be assigned to them.`;

/**
 * Why this assignment is refused, or null. Only a NEW assignment is asked: the person the
 * opportunity is already with is left as they are, whoever they are.
 */
export function assigneeFieldOnlyProblem(o: {
  assigneeId: string | null | undefined;
  currentId: string | null | undefined;
  fieldOnly: ReadonlySet<string>;
  name?: string | null | undefined;
}): string | null {
  if (!o.assigneeId || o.assigneeId === o.currentId) return null;
  return o.fieldOnly.has(o.assigneeId) ? technicianNotAssignable(o.name) : null;
}
