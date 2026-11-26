import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * A short fingerprint of everything that changes what a dashboard shows about classes, for one viewer:
 * - any class in their batches added, edited, cancelled or removed;
 * - any class quiz made, released or closed;
 * - the countdown labels: for each class in the hour before it starts and until a while after it ends,
 *   the minute ("Starts in 3 mins"), "live", or how far past the end it is.
 * A page only needs reloading when this changes, so a quiet page costs one small query per check.
 * One round trip: the viewer's role and batches are worked out inside the same query.
 */
export async function liveSignature(userId: string) {
  const [row] = await db.execute<{ sessions: string; quizzes: string; phases: string }>(sql`
    with me as (select role from profiles where id = ${userId} and is_active),
    b as (
      select id from batches where exists (select 1 from me where role = 'admin')
      union select id from batches where teacher_id = ${userId} and exists (select 1 from me where role = 'teacher')
      union select batch_id from enrollments
        where student_profile_id = ${userId} and status = 'active' and exists (select 1 from me where role = 'student')
    ),
    s as (select id, status, starts_at, ends_at, updated_at from class_sessions where batch_id in (select id from b))
    select
      (select count(*) || ':' || coalesce(max(updated_at)::text, '') from s) as sessions,
      (select count(*) || ':' || count(*) filter (where closes_at > now()) || ':' || coalesce(max(updated_at)::text, '')
         from class_quizzes where batch_id in (select id from b)) as quizzes,
      (select coalesce(string_agg(id::text || ':' || status || ':' ||
          case
            when now() < starts_at then ceil(extract(epoch from starts_at - now()) / 60)::text
            when now() < ends_at then 'live'
            else 'over' || (now() > ends_at + interval '30 minutes')::int || (now() > starts_at + interval '90 minutes')::int
          end, ',' order by id), '')
         from s
         where starts_at < now() + interval '61 minutes'
           and (ends_at > now() - interval '35 minutes' or starts_at > now() - interval '95 minutes')) as phases
  `);
  const text = row ? `${row.sessions}|${row.quizzes}|${row.phases}` : "";
  return createHash("sha1").update(text).digest("base64url").slice(0, 16);
}
