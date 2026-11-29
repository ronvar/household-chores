DROP INDEX `idx_assignments_chore_date`;--> statement-breakpoint
ALTER TABLE `assignments` ADD `discarded_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_assignments_chore_date` ON `assignments` (`chore_id`,`scheduled_date`) WHERE "assignments"."superseded_by_assignment_id" IS NULL AND "assignments"."discarded_at" IS NULL;