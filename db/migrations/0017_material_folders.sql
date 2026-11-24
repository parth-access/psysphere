CREATE TABLE "material_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "study_materials" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
ALTER TABLE "material_folders" ADD CONSTRAINT "material_folders_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_folders" ADD CONSTRAINT "material_folders_parent_id_material_folders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."material_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_folders" ADD CONSTRAINT "material_folders_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "material_folders_batch_idx" ON "material_folders" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "material_folders_parent_idx" ON "material_folders" USING btree ("parent_id");--> statement-breakpoint
ALTER TABLE "study_materials" ADD CONSTRAINT "study_materials_folder_id_material_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."material_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "study_materials_folder_idx" ON "study_materials" USING btree ("folder_id");