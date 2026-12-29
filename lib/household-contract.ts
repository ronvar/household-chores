import { z } from "zod/v4";

const id = z.int();
const text = z.string();

const Person = z.object({ id, name: text, active: id, profile_image: text.nullable() });
const Chore = z.object({ id, title: text, emoji: text, points: id, frequency: text, days: text, active: id });
const Assignment = z.object({
  id, chore_id: id, person_id: id, scheduled_date: text, due_date: text, available_date: text,
  repeated: z.boolean(), earlier_schedule: z.boolean(), completed_at: text.nullable(),
  completed_by_person_id: id.nullable().optional(), completed_by_name: text.nullable().optional(),
  title_snapshot: text, points_snapshot: id, person_name: text, emoji: text,
  recovery_of_assignment_id: id.nullable().optional(), recovered_by_person_id: id.nullable().optional(),
  status: z.enum(["available", "early", "missed", "completed"]),
  can_cover: z.boolean(),
});
const BoardEvent = z.object({ id, actor_name: text, message: text, created_at: text });
const PersonRequest = z.object({ id, name: text, status: text, person_id: id.nullable() });
const Preference = z.object({ person_id: id, chore_id: id, strength: id, updated_at: text });
const Trade = z.object({
  id, requester_id: id, recipient_id: id, offered_assignment_id: id, requested_assignment_id: id,
  status: text, created_at: text, responded_at: text.nullable(), requester_name: text, recipient_name: text,
  offered_title: text, requested_title: text,
});
const HouseholdBoard = z.object({
  today: text, weekStart: text, people: z.array(Person), chores: z.array(Chore),
  assignments: z.array(Assignment), events: z.array(BoardEvent), pendingRequests: z.array(PersonRequest),
  preferences: z.array(Preference), trades: z.array(Trade), myRequest: PersonRequest.nullable(),
  isRonApprover: z.boolean(), approvalConfigured: z.boolean(),
});
const AssignmentMutation = z.object({
  actorPersonId: id, id, action: z.enum(["complete", "undo", "coverMissed"]),
});

export const householdContract = { Person, Chore, Assignment, BoardEvent, PersonRequest, Preference, Trade, HouseholdBoard, AssignmentMutation };
export type Assignment = z.infer<typeof Assignment>;
export type Chore = z.infer<typeof Chore>;
export type Person = z.infer<typeof Person>;
export type HouseholdBoard = z.infer<typeof HouseholdBoard>;
export type AssignmentMutation = z.infer<typeof AssignmentMutation>;
