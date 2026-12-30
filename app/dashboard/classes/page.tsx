import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { CancelClass, ClassControls } from "@/features/dashboard/ui/ClassControls";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { db } from "@/db";
import { classSessions } from "@/db/schema/academic/classSessions";
import { batches } from "@/db/schema/core/batches";
import { eq, desc, isNotNull, and } from "drizzle-orm";
import { Video, Calendar as CalendarIcon, Clock, BookOpen, AlertTriangle, ExternalLink } from "lucide-react";
import { createClassSessionAction } from "./actions";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { getConnectedClient, hasDriveScope } from "@/server/integrations/google";
import { RecordingPanel, type RecordingSummary } from "@/features/recordings/ui/RecordingPanel";
import { recordingsFor, settleRecordings, type Recording } from "@/src/domains/recordings/service";
import { isWatchable } from "@/src/domains/recordings/limits";
import { teacherQuizzesFor } from "@/src/domains/quizzes/service";
import { QuizLink } from "@/features/quizzes/ui/QuizLink";
import { formatIST, istDateInput } from "@/lib/ids";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
/** Weekly repeats and emails to a whole batch take a while. */
export const maxDuration = 300;
import { getSettings } from "@/src/domains/settings/service";

function recordingSummary(r: Recording | undefined): RecordingSummary {
  if (!r) return { status: "none" };
  if (isWatchable(r)) return { status: "live", liveUntil: r.expiresAt ? formatIST(r.expiresAt) : undefined };
  if (r.status === "ready") return { status: "expired" };
  return { status: r.status };
}

export default async function ClassesPage() {
  const profile = await enforcePageRole([ROLES.ADMIN, ROLES.TEACHER]);

  // 1. Fetch live class sessions joined with their parent batch
  // Admins see all classes; teachers only see classes for their assigned batches
  const sessionsConditions = [];

  if (profile.role === "teacher") {
    sessionsConditions.push(eq(batches.teacherId, profile.id));
  }

  const sessionsQuery = db
    .select({
      id: classSessions.id,
      title: classSessions.title,
      topicTitle: classSessions.topicTitle,
      meetingUrl: classSessions.meetingUrl,
      startsAt: classSessions.startsAt,
      endsAt: classSessions.endsAt,
      status: classSessions.status,
      batchName: batches.name,
    })
    .from(classSessions)
    .innerJoin(batches, eq(classSessions.batchId, batches.id));

  if (sessionsConditions.length > 0) {
    sessionsQuery.where(and(...sessionsConditions));
  }


  // 2. Fetch active batches to schedule sessions onto
  // Admins can schedule for any batch with an assigned teacher; teachers only for their assigned batches
  const batchesConditions = [eq(batches.isActive, true)];

  if (profile.role === "teacher") {
    batchesConditions.push(eq(batches.teacherId, profile.id));
  } else {
    batchesConditions.push(isNotNull(batches.teacherId));
  }

  // 3. Run the independent look-ups together, with the Google integration status and settings
  const [, sessions, batchesList, googleConnection, settings] = await Promise.all([
    settleRecordings(),
    sessionsQuery.orderBy(desc(classSessions.startsAt)),
    db.select().from(batches).where(and(...batchesConditions)),
    getConnectedClient(),
    getSettings(),
  ]);

  // 4. Recordings for the classes shown under Past Lectures, and quizzes for every class shown
  const nowForRecordings = new Date();
  const shownPast = sessions.filter((cls) => cls.status === "cancelled" || cls.status === "completed" || new Date(cls.endsAt) <= nowForRecordings).slice(0, 10);
  const shownActive = sessions.filter((cls) => cls.status !== "cancelled" && cls.status !== "completed" && new Date(cls.endsAt) > nowForRecordings);
  const [recordings, quizzes] = await Promise.all([
    recordingsFor(shownPast.map((cls) => cls.id)),
    teacherQuizzesFor([...shownActive, ...shownPast].map((cls) => cls.id)),
  ]);

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <PageHeader 
        title="Classes Schedule" 
        description={profile.role === "admin" 
          ? "Schedule, host, and track live interactive digital whiteboarding lectures and doubt-clearing sessions globally."
          : "Schedule and host interactive live lessons for your assigned batch cohorts."
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Sessions List */}
        <div className="lg:col-span-2 space-y-8">
          
          {/* Subsection 1: Active & Upcoming Lectures */}
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-ink-500 uppercase tracking-wider flex items-center justify-between">
              <span className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-primary opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-primary"></span>
                </span>
                Active &amp; Upcoming Lectures
              </span>
              <span className="text-xs bg-paper-deep text-ink-700 px-2 py-0.5 rounded-full font-bold">
                {sessions.filter(cls => cls.status !== "cancelled" && cls.status !== "completed" && new Date(cls.endsAt) > new Date()).length}
              </span>
            </h2>

            {(() => {
              const now = new Date();
              // The query gives the latest class first; here the soonest one leads.
              const activeSessions = sessions.filter(cls => {
                const endsAt = new Date(cls.endsAt);
                return cls.status !== "cancelled" && cls.status !== "completed" && endsAt > now;
              }).reverse();

              if (activeSessions.length === 0) {
                return (
                  <div className="text-center py-10 px-4 bg-white border border-line rounded-2xl text-ink-500">
                    <BookOpen className="w-10 h-10 text-ink-300 mx-auto mb-2.5" />
                    <p className="text-sm font-semibold text-ink-900">No active or upcoming classes</p>
                    <p className="text-xs text-ink-500 mt-1">
                      {profile.role === "admin" 
                        ? "Create a session for an active cohort using the schedule panel."
                        : "No lectures on your immediate horizon. Feel free to plan one!"
                      }
                    </p>
                  </div>
                );
              }

              const featuredNextSession = activeSessions[0];
              const remainingSessions = activeSessions.slice(1);

              const startsAtFeatured = new Date(featuredNextSession.startsAt);
              const endsAtFeatured = new Date(featuredNextSession.endsAt);
              const diffMsFeatured = startsAtFeatured.getTime() - now.getTime();
              const diffMinsFeatured = Math.ceil(diffMsFeatured / (1000 * 60));

              let featuredCountdownText = "";
              let isLive = false;
              if (now >= startsAtFeatured && now <= endsAtFeatured) {
                featuredCountdownText = "LIVE NOW";
                isLive = true;
              } else if (diffMinsFeatured > 0 && diffMinsFeatured <= 60) {
                featuredCountdownText = `Starts in ${diffMinsFeatured} min${diffMinsFeatured === 1 ? "" : "s"}`;
              } else {
                const dayStr = startsAtFeatured.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
                const timeStr = startsAtFeatured.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
                featuredCountdownText = `${dayStr} at ${timeStr}`;
              }

              return (
                <div className="space-y-6">
                  {/* FEATURED NEXT CLASS BLOCK */}
                  <div className="relative overflow-hidden bg-radial from-stone-50 to-white border-2 border-brand-primary/20 rounded-2xl p-6 transition-all ">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-brand-surface/30 rounded-full blur-2xl -z-10" />
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                      <div className="space-y-3 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[9px] font-black px-2.5 py-1 bg-brand-primary text-white rounded-md uppercase tracking-wider">
                            Next Class
                          </span>
                          <span className={cn(
                            "px-2.5 py-1 text-[9px] font-bold rounded-md border uppercase tracking-wider",
                            isLive 
                              ? "bg-rose-50 text-rose-600 border-rose-200 animate-pulse" 
                              : "bg-marigold-100 text-gold-700 border-marigold-100"
                          )}>
                            {featuredCountdownText}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 bg-paper-deep text-ink-700 rounded-md uppercase tracking-wider">
                            {featuredNextSession.batchName}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-serif font-bold text-xl text-ink-900 leading-snug">{featuredNextSession.title}</h3>
                          <p className="text-xs text-ink-700 mt-1 flex items-center gap-1.5">
                            <span className="text-ink-500">Topic:</span>
                            <span className="font-semibold text-ink-700">{featuredNextSession.topicTitle}</span>
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 w-full md:w-auto flex flex-col gap-2">
                        <QuizLink sessionId={featuredNextSession.id} quiz={quizzes.get(featuredNextSession.id)} />
                        <a 
                          href={featuredNextSession.meetingUrl} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-brand-primary text-white hover:bg-brand-primary-hover rounded-xl text-xs font-bold transition-all hover:shadow-lg cursor-pointer transform hover:scale-102"
                        >
                          <Video className="w-4 h-4" />
                          Join Lecture
                          <ExternalLink className="w-3 h-3 ml-0.5" />
                        </a>
                      </div>
                    </div>
                    <ClassControls cls={featuredNextSession} />
                  </div>

                  {/* REMAINING CLASSES LIST */}
                  {remainingSessions.length > 0 && (
                    <div className="space-y-3">
                      <span className="block text-[10px] font-bold text-ink-500 uppercase tracking-wider px-1">Other Scheduled Sessions</span>
                      <div className="flex flex-col gap-4">
                        {remainingSessions.map((cls) => {
                          const clsStartsAt = new Date(cls.startsAt);
                          const clsEndsAt = new Date(cls.endsAt);
                          const clsDiffMs = clsStartsAt.getTime() - now.getTime();
                          const clsDiffMins = Math.ceil(clsDiffMs / (1000 * 60));

                          let badgeStyle = "bg-paper text-ink-700 border-line";
                          let contextualStatus = "Upcoming";

                          if (clsDiffMins > 0 && clsDiffMins <= 15) {
                            contextualStatus = "Starts Soon";
                            badgeStyle = "bg-marigold-100 text-gold-700 border-marigold-100 font-semibold";
                          }

                          const clsDurationMins = Math.round((clsEndsAt.getTime() - clsStartsAt.getTime()) / (1000 * 60));

                          return (
                            <DashboardCard key={cls.id} className="p-0 hover:border-brand-primary/10 transition-all duration-300 hover:shadow-xs">
                              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-5 gap-6">
                                <div className="flex-1 space-y-2.5">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[10px] font-bold px-2 py-0.5 bg-paper-deep text-ink-700 rounded-md uppercase tracking-wider">
                                      {cls.batchName}
                                    </span>
                                    <span className={cn("px-2 py-0.5 text-[9px] font-bold rounded-md border uppercase tracking-wider", badgeStyle)}>
                                      {contextualStatus === "Starts Soon" ? `Starts Soon (${clsDiffMins}m)` : contextualStatus}
                                    </span>
                                  </div>
                                  
                                  <div>
                                    <h4 className="font-serif font-bold text-base text-ink-900 leading-snug">{cls.title}</h4>
                                    <p className="text-xs text-ink-500 mt-0.5">Topic: <strong className="font-semibold text-ink-700">{cls.topicTitle}</strong></p>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-500 pt-1 border-t border-line">
                                    <span className="flex items-center gap-1">
                                      <CalendarIcon className="w-3.5 h-3.5 text-ink-500" />
                                      {clsStartsAt.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}
                                    </span>
                                    <span className="flex items-center gap-1">
                                      <Clock className="w-3.5 h-3.5 text-ink-500" />
                                      {clsStartsAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} ({clsDurationMins}m)
                                    </span>
                                  </div>
                                </div>
                                
                                <div className="w-full sm:w-auto shrink-0 flex flex-col gap-2">
                                  <QuizLink sessionId={cls.id} quiz={quizzes.get(cls.id)} />
                                  <a 
                                    href={cls.meetingUrl} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="w-full sm:w-auto px-4 py-2 bg-paper text-ink-700 hover:bg-paper-deep border border-line/60 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                                  >
                                    <Video className="w-3.5 h-3.5" />
                                    Join Call
                                    <ExternalLink className="w-3 h-3 ml-0.5" />
                                  </a>
                                </div>
                              </div>
                              <ClassControls cls={cls} />
                            </DashboardCard>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Subsection 2: Past Lectures */}
          <div className="space-y-4 pt-4">
            <h2 className="text-sm font-semibold text-ink-500 uppercase tracking-wider flex items-center justify-between border-t border-line pt-6">
              <span>Past Lectures</span>
              <span className="text-xs bg-paper text-ink-500 px-2 py-0.5 rounded-full">
                {sessions.filter(cls => cls.status === "cancelled" || cls.status === "completed" || new Date(cls.endsAt) <= new Date()).length}
              </span>
            </h2>

            {(() => {
              const now = new Date();
              const pastSessions = sessions.filter(cls => {
                const endsAt = new Date(cls.endsAt);
                return cls.status === "cancelled" || cls.status === "completed" || endsAt <= now;
              });

              if (pastSessions.length === 0) {
                return null;
              }

              return (
                <div className="flex flex-col gap-4">
                  {pastSessions.slice(0, 10).map((cls) => {
                    const startsAt = new Date(cls.startsAt);
                    const endsAt = new Date(cls.endsAt);
                    const isCancelled = cls.status === "cancelled";
                    const durationMins = Math.round((endsAt.getTime() - startsAt.getTime()) / (1000 * 60));

                    return (
                      <div key={cls.id} className="bg-paper/50 border border-line/60 rounded-2xl p-5 hover:bg-paper hover:border-line transition-colors">
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="space-y-2 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-bold px-2 py-0.5 bg-paper-deep text-ink-500 rounded-md uppercase tracking-wider">
                                {cls.batchName}
                              </span>
                              {isCancelled ? (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-rose-50 text-rose-600 border border-rose-100 uppercase tracking-wider">
                                  Cancelled
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-sage-100 text-sage-600 border border-sage-100 uppercase tracking-wider">
                                  Completed
                                </span>
                              )}
                            </div>

                            <div>
                              <h4 className="font-serif font-bold text-base text-ink-700">{cls.title}</h4>
                              <p className="text-xs text-ink-500">Topic: <span className="text-ink-700 font-medium">{cls.topicTitle}</span></p>
                            </div>

                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                              <span className="flex items-center gap-1">
                                <CalendarIcon className="w-3.5 h-3.5" />
                                {startsAt.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}
                              </span>
                              <span>•</span>
                              <span className="flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                {startsAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} ({durationMins}m)
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0">
                            <span className="inline-flex items-center gap-1 px-3 py-1 bg-paper-deep text-ink-500 rounded-lg text-xs font-semibold">
                              {isCancelled ? "Cancelled" : "✓ Finished"}
                            </span>
                          </div>
                        </div>
                        {!isCancelled && (
                          <div className="mt-4 border-t border-line pt-4 space-y-3">
                            <QuizLink sessionId={cls.id} quiz={quizzes.get(cls.id)} />
                            <RecordingPanel
                              sessionId={cls.id}
                              recording={recordingSummary(recordings.get(cls.id))}
                              driveReady={hasDriveScope(googleConnection?.scopes)}
                              isAdmin={profile.role === "admin"}
                            />
                            {!recordings.get(cls.id) && (
                              <CancelClass cls={cls} label="This class didn’t happen" message={`Mark “${cls.title}” as not held? Its attendance is removed and it stops counting in reports. This can’t be undone.`} />
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {pastSessions.length > 10 && (
                    <p className="text-center text-xs text-ink-500 font-medium italic pt-2">
                      Showing latest 10 finished sessions.
                    </p>
                  )}
                </div>
              );
            })()}
          </div>

        </div>

        {/* Schedule Sidepanel Form */}
        <div className="space-y-6">
          <DashboardCard title="Schedule a class">
            {batchesList.length === 0 ? (
              <div className="text-center py-6 text-sm text-ink-500 p-2">
                <p className="font-medium text-gold-700 bg-marigold-100 border border-marigold-100 p-4 rounded-xl">
                  {profile.role === "admin"
                    ? "Please create an active batch cohort and assign an instructor before scheduling any live lectures."
                    : "You are not currently assigned to any active batch cohorts. Please contact the administrator to assign you to a batch."
                  }
                </p>
              </div>
            ) : (
              <ActionForm action={createClassSessionAction} submit="Schedule class" clear buttonClassName="w-full min-h-11">
                <FormField label="Batch">
                  <select name="batchId" required className={fieldClass}>
                    {batchesList.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
                  </select>
                </FormField>
                <FormField label="Title"><input name="title" required maxLength={100} placeholder="e.g. Cognitive Psychology Intro" className={fieldClass} /></FormField>
                <FormField label="Topic"><input name="topicTitle" required maxLength={200} placeholder="e.g. Memory structures and processing" className={fieldClass} /></FormField>
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Date"><input type="date" name="date" required defaultValue={istDateInput(new Date())} className={fieldClass} /></FormField>
                  <FormField label="Starts at"><input type="time" name="time" required defaultValue={settings.defaultClassTime} className={fieldClass} /></FormField>
                </div>
                <FormField label="Length">
                  <select name="duration" defaultValue={String(settings.defaultClassMinutes)} className={fieldClass}>
                    {[...new Set([45, 60, 75, 90, 120, settings.defaultClassMinutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} minutes</option>)}
                  </select>
                </FormField>
                <FormField label="Repeat" hint="Adds a class on the same day and time each week. For a batch that meets three days a week, do this once per day.">
                  <select name="weeks" defaultValue="1" className={fieldClass}>
                    <option value="1">Just once</option>
                    {[4, 8, 12, 16, 24].map((n) => <option key={n} value={n}>Every week, {n} classes</option>)}
                  </select>
                </FormField>
                <p className="flex items-start gap-2 text-[13px] text-ink-500">
                  <Video className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> Each class gets its own Google Meet link. A long repeat takes up to a minute.
                </p>
                {!googleConnection && (
                  <p className="flex items-start gap-2 rounded-xl bg-marigold-100 p-3 text-sm font-medium text-gold-700">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Google Calendar isn’t connected, so classes can’t be scheduled. {profile.role === "admin" ? <a href="/dashboard/settings" className="font-bold underline">Connect it in Settings</a> : "Ask the admin to connect it."}</span>
                  </p>
                )}
              </ActionForm>
            )}
          </DashboardCard>
        </div>
      </div>
    </div>
  );
}
