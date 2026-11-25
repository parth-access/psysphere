CREATE TABLE "class_quiz_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quiz_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"prompt" text NOT NULL,
	"options" jsonb NOT NULL,
	"correct_option_id" text NOT NULL,
	"explanation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "class_quiz_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quiz_id" uuid NOT NULL,
	"student_profile_id" uuid NOT NULL,
	"answers" jsonb NOT NULL,
	"correct_count" integer NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_quiz_responses_quiz_student_unique" UNIQUE("quiz_id","student_profile_id")
);
--> statement-breakpoint
CREATE TABLE "class_quizzes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"released_at" timestamp with time zone,
	"closes_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_quizzes_session_unique" UNIQUE("session_id"),
	CONSTRAINT "class_quizzes_window_check" CHECK ("class_quizzes"."closes_at" is null or "class_quizzes"."released_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "class_quiz_questions" ADD CONSTRAINT "class_quiz_questions_quiz_id_class_quizzes_id_fk" FOREIGN KEY ("quiz_id") REFERENCES "public"."class_quizzes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_quiz_responses" ADD CONSTRAINT "class_quiz_responses_quiz_id_class_quizzes_id_fk" FOREIGN KEY ("quiz_id") REFERENCES "public"."class_quizzes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_quiz_responses" ADD CONSTRAINT "class_quiz_responses_student_profile_id_profiles_id_fk" FOREIGN KEY ("student_profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_quizzes" ADD CONSTRAINT "class_quizzes_session_id_class_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."class_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_quizzes" ADD CONSTRAINT "class_quizzes_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_quizzes" ADD CONSTRAINT "class_quizzes_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "class_quiz_questions_quiz_idx" ON "class_quiz_questions" USING btree ("quiz_id","position");--> statement-breakpoint
CREATE INDEX "class_quiz_responses_student_idx" ON "class_quiz_responses" USING btree ("student_profile_id");--> statement-breakpoint
CREATE INDEX "class_quizzes_batch_closes_idx" ON "class_quizzes" USING btree ("batch_id","closes_at");