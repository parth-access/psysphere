import {
  pgTable,
  uuid,
  timestamp,
  date,
  unique,
  index,
} from "drizzle-orm/pg-core";

import { studentProfiles } from "./studentProfiles";
import { batches } from "./batches";

import { timestamps } from "../common";
import { enrollmentStatusEnum } from "../enums";

export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    studentProfileId: uuid("student_profile_id")
      .notNull()
      .references(() => studentProfiles.profileId, {
        onDelete: "cascade",
      }),

    batchId: uuid("batch_id")
      .notNull()
      .references(() => batches.id, {
        onDelete: "cascade",
      }),

    status: enrollmentStatusEnum("status")
      .default("active")
      .notNull(),

    enrolledAt: timestamp("enrolled_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    leftAt: timestamp("left_at", {
      withTimezone: true,
    }),

    /** The day the next fee is due (India date). Null means no end date has been set. */
    paidUntil: date("paid_until"),

    feeRemindedAt: timestamp("fee_reminded_at", { withTimezone: true }),

    ...timestamps,
  },
  (table) => ({
    studentIdx: index("enrollments_student_idx").on(
      table.studentProfileId
    ),

    batchIdx: index("enrollments_batch_idx").on(
      table.batchId
    ),

    uniqueEnrollment: unique("enrollments_student_batch_unique").on(
      table.studentProfileId,
      table.batchId
    ),
  })
);