import React, { useState } from 'react';
import {
  ArrowRightCircle,
  Bell,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Plus,
  UserCheck,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AnimatedCounter,
  AnimatedProgressBar,
  EmptyState,
  SF_MOTION,
  SegmentedTabs,
  StaggerCard,
  StaggerGrid,
  StatusDistributionChart,
  StatusText,
} from './DesignSystem';
import { apiRequest } from '../utils/apiClient';
import { buildStatusBreakdown } from '../utils/dashboardAnalytics';
import { downloadMediaTeamPdfReport, downloadTasksCsv } from '../utils/pdfExport';
import { calculateTaskStats, validatePasswordStrength } from '../utils/serveflowLogic';
import type {
  DepartmentTask,
  Meeting,
  NotificationItem,
  SundayProgramme,
  UserProfile,
  WeeklyReview,
} from '../types';

export { EmptyState };

const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-sm text-[#1C3029] placeholder:text-[#718177]/65 transition-colors focus:outline-none focus:border-[#073B30] focus:ring-2 focus:ring-[#073B30]/15';

const compactInputClass =
  'px-3 py-2 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-xs text-[#1C3029] transition-colors focus:outline-none focus:border-[#073B30] focus:ring-2 focus:ring-[#073B30]/15';

/* ---------------- NOTIFICATIONS VIEW ---------------- */
export function NotificationsView({
  notifications,
  onRefresh,
  onNavigateTab,
}: {
  notifications: NotificationItem[];
  onRefresh: () => Promise<void>;
  onNavigateTab: (tab: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  const handleMarkRead = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAllRead = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-5">
      <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-[#1C3029]">Notification Center</h2>
          <p className="text-xs text-[#718177] mt-0.5">
            Task assignments, submission alerts, review feedback, and meeting updates.
          </p>
        </div>
        {unreadCount > 0 && (
          <motion.button
            type="button"
            disabled={busy}
            whileTap={{ scale: 0.98 }}
            transition={SF_MOTION.buttonTap}
            onClick={handleMarkAllRead}
            className="px-4 py-2 rounded-xl border border-[#073B30]/35 text-xs font-semibold text-[#073B30] hover:bg-[#DDF2E8]/45 transition-colors cursor-pointer"
          >
            Mark All Read
          </motion.button>
        )}
      </div>

      {notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="You're all caught up."
          description="Notifications will appear here when tasks are assigned, submitted, reviewed, or meetings are scheduled."
        />
      ) : (
        <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl divide-y divide-[#78865A]/15 overflow-hidden shadow-xs">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                !n.isRead ? 'bg-[#DDF2E8]/35' : 'hover:bg-[#F5F3E9]/45'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#718177]">
                  <Bell className="w-3.5 h-3.5 text-[#78865A]" />
                  <span className="font-semibold text-[#1C3029]">{n.title}</span>
                  {!n.isRead && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#073B30]">Unread</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{new Date(n.createdAt).toLocaleString()}</span>
                </div>
                <p className="text-sm text-[#1C3029]/90">{n.message}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigateTab(n.linkTab)}
                  className="px-3.5 py-1.5 rounded-xl border border-[#78865A]/30 bg-[#FFFFFF] text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] transition-colors cursor-pointer"
                >
                  Open
                </button>
                {!n.isRead && (
                  <motion.button
                    type="button"
                    disabled={busy}
                    whileTap={{ scale: 0.97 }}
                    transition={SF_MOTION.buttonTap}
                    onClick={() => handleMarkRead(n.id)}
                    className="px-3.5 py-1.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Mark Read
                  </motion.button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- REPORTS VIEW ---------------- */
export function ReportsView({
  organizationName,
  departmentName,
  tasks,
  users,
}: {
  organizationName: string;
  departmentName: string;
  tasks: DepartmentTask[];
  users: UserProfile[];
}) {
  const [period, setPeriod] = useState<'Weekly' | 'Monthly' | 'All Time'>('Weekly');

  const now = Date.now();
  const filteredTasks = tasks.filter((t) => {
    if (period === 'All Time') return true;
    const created = new Date(t.createdAt).getTime();
    const days = period === 'Weekly' ? 7 : 30;
    return now - created <= days * 24 * 60 * 60 * 1000;
  });

  const stats = calculateTaskStats(filteredTasks);
  const breakdown = buildStatusBreakdown(filteredTasks);
  const memberRows = users.filter((u) => u.role !== 'SUPER_ADMIN');

  return (
    <div className="space-y-6">
      <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-[#1C3029]">Departmental Reports & Analytics</h2>
          <p className="text-xs text-[#718177] mt-0.5">
            {organizationName} · {departmentName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedTabs
            tabs={['Weekly', 'Monthly', 'All Time'] as const}
            value={period}
            onChange={setPeriod}
            layoutId="sf-reports-period"
          />

          <motion.button
            type="button"
            disabled={filteredTasks.length === 0}
            whileTap={{ scale: 0.98 }}
            transition={SF_MOTION.buttonTap}
            onClick={() => downloadTasksCsv(filteredTasks, users, period)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#073B30]/35 bg-[#FFFFFF] text-xs font-semibold text-[#073B30] disabled:opacity-40 hover:bg-[#DDF2E8]/40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </motion.button>

          <motion.button
            type="button"
            disabled={filteredTasks.length === 0}
            whileTap={{ scale: 0.98 }}
            transition={SF_MOTION.buttonTap}
            onClick={() =>
              downloadMediaTeamPdfReport({
                organizationName,
                departmentName,
                periodLabel: period,
                tasks: filteredTasks,
                users,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </motion.button>
        </div>
      </div>

      {filteredTasks.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Reports will become available as your department records activity."
          description="Once Media Team tasks are created, submitted, and reviewed, weekly and monthly accountability reports will populate automatically."
        />
      ) : (
        <>
          <StaggerGrid className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Total Tasks ({period})</p>
              <p className="text-2xl font-bold text-[#1C3029] mt-1.5">
                <AnimatedCounter value={stats.total} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Approved Deliverables</p>
              <p className="text-2xl font-bold text-[#073B30] mt-1.5">
                <AnimatedCounter value={stats.approved} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Overdue Tasks</p>
              <p className="text-2xl font-bold text-red-700 mt-1.5">
                <AnimatedCounter value={stats.overdue} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Completion Rate</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#1C3029] mt-1.5">
                {stats.completionRate === null ? '—' : <AnimatedCounter value={stats.completionRate} suffix="%" />}
              </p>
            </StaggerCard>
          </StaggerGrid>

          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-[#1C3029]">Task Status Distribution ({period})</h3>
            <StatusDistributionChart items={breakdown} />
          </div>

          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-[#78865A]/15">
              <h3 className="text-sm font-bold text-[#1C3029]">Member Activity Summary</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F3E9]/80 text-[#718177] font-semibold">
                  <tr>
                    <th className="px-3.5 sm:px-5 py-3 whitespace-nowrap">Member</th>
                    <th className="px-3.5 sm:px-5 py-3 whitespace-nowrap">Unit</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right whitespace-nowrap">Assigned</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right whitespace-nowrap">Approved</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right whitespace-nowrap">Pending</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right whitespace-nowrap">Overdue</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right whitespace-nowrap">Completion</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#78865A]/15">
                  {memberRows.map((m) => {
                    const mTasks = filteredTasks.filter((t) => t.assignedToId === m.id);
                    const mStats = calculateTaskStats(mTasks);
                    return (
                      <tr key={m.id} className="hover:bg-[#F5F3E9]/45 transition-colors">
                        <td className="px-3.5 sm:px-5 py-3 font-semibold text-[#1C3029] whitespace-nowrap">
                          {m.fullName}
                        </td>
                        <td className="px-3.5 sm:px-5 py-3 text-[#718177] whitespace-nowrap">{m.teamUnit}</td>
                        <td className="px-3.5 sm:px-5 py-3 text-right font-mono-tabular whitespace-nowrap">
                          {mStats.total}
                        </td>
                        <td className="px-3.5 sm:px-5 py-3 text-right font-mono-tabular text-[#073B30] font-semibold whitespace-nowrap">
                          {mStats.approved}
                        </td>
                        <td className="px-3.5 sm:px-5 py-3 text-right font-mono-tabular whitespace-nowrap">
                          {mStats.pending + mStats.inProgress + mStats.submittedForReview}
                        </td>
                        <td className="px-3.5 sm:px-5 py-3 text-right font-mono-tabular text-red-700 whitespace-nowrap">
                          {mStats.overdue}
                        </td>
                        <td className="px-3.5 sm:px-5 py-3 text-right font-mono-tabular font-semibold whitespace-nowrap">
                          {mStats.completionRate === null ? '—' : `${mStats.completionRate}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- WEEKLY REVIEWS VIEW ---------------- */
export function WeeklyReviewsView({
  weeklyReviews,
  tasks,
  onRefresh,
  onNotify,
}: {
  weeklyReviews: WeeklyReview[];
  tasks: DepartmentTask[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [weekEnding, setWeekEnding] = useState(() => new Date().toISOString().slice(0, 10));
  const [challengesSummary, setChallengesSummary] = useState('');
  const [sundayFocus, setSundayFocus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const liveStats = calculateTaskStats(tasks);
  const reportedChallenges = tasks.flatMap((t) =>
    t.comments
      .filter((c) => c.commentType === 'challenge')
      .map((c) => ({ taskTitle: t.title, author: c.authorName, content: c.content }))
  );

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/api/weekly-reviews', {
        method: 'POST',
        body: JSON.stringify({
          weekEnding,
          challengesSummary,
          sundayFocus,
        }),
      });
      setChallengesSummary('');
      setSundayFocus('');
      await onRefresh();
      onNotify('Weekly accountability review recorded.');
    } catch (err: any) {
      setError(err.message || 'Unable to save weekly review.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-5 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-[#1C3029]">Friday Accountability Review</h2>
          <p className="text-xs text-[#718177] mt-0.5">
            Live departmental task metrics computed directly from current records.
          </p>
        </div>

        <StaggerGrid className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <StaggerCard className="p-3.5 rounded-xl bg-[#F5F3E9]/65 border border-[#78865A]/20">
            <p className="text-[11px] font-semibold text-[#718177]">Assigned</p>
            <p className="text-xl font-bold mt-0.5 text-[#1C3029]">
              <AnimatedCounter value={liveStats.total} />
            </p>
          </StaggerCard>
          <StaggerCard className="p-3.5 rounded-xl bg-[#F5F3E9]/65 border border-[#78865A]/20">
            <p className="text-[11px] font-semibold text-[#718177]">Approved</p>
            <p className="text-xl font-bold text-[#073B30] mt-0.5">
              <AnimatedCounter value={liveStats.approved} />
            </p>
          </StaggerCard>
          <StaggerCard className="p-3.5 rounded-xl bg-[#F5F3E9]/65 border border-[#78865A]/20">
            <p className="text-[11px] font-semibold text-[#718177]">Pending / Active</p>
            <p className="text-xl font-bold text-[#1C3029] mt-0.5">
              <AnimatedCounter value={liveStats.pending + liveStats.inProgress + liveStats.submittedForReview} />
            </p>
          </StaggerCard>
          <StaggerCard className="p-3.5 rounded-xl bg-[#F5F3E9]/65 border border-[#78865A]/20">
            <p className="text-[11px] font-semibold text-[#718177]">Revision Required</p>
            <p className="text-xl font-bold text-amber-700 mt-0.5">
              <AnimatedCounter value={liveStats.revisionRequired} />
            </p>
          </StaggerCard>
          <StaggerCard className="p-3.5 rounded-xl bg-[#F5F3E9]/65 border border-[#78865A]/20">
            <p className="text-[11px] font-semibold text-[#718177]">Overdue</p>
            <p className="text-xl font-bold text-red-700 mt-0.5">
              <AnimatedCounter value={liveStats.overdue} />
            </p>
          </StaggerCard>
        </StaggerGrid>

        {reportedChallenges.length > 0 && (
          <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5">
            <p className="text-xs font-bold text-amber-900">Member-Reported Challenges</p>
            {reportedChallenges.map((rc, idx) => (
              <p key={idx} className="text-xs text-[#1C3029]">
                <span className="font-semibold">{rc.author}</span> ({rc.taskTitle}): {rc.content}
              </p>
            ))}
          </div>
        )}

        {error && <p className="text-xs text-red-700">{error}</p>}

        <form onSubmit={handleSaveReview} className="space-y-3 pt-3 border-t border-[#78865A]/15">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="rev-week" className="block text-xs font-semibold text-[#1C3029] mb-1">
                Week Ending Date
              </label>
              <input
                id="rev-week"
                type="date"
                required
                value={weekEnding}
                onChange={(e) => setWeekEnding(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="rev-focus" className="block text-xs font-semibold text-[#1C3029] mb-1">
                Upcoming Sunday Focus
              </label>
              <input
                id="rev-focus"
                type="text"
                value={sundayFocus}
                onChange={(e) => setSundayFocus(e.target.value)}
                placeholder="Key priorities for this Sunday's service..."
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label htmlFor="rev-challenges" className="block text-xs font-semibold text-[#1C3029] mb-1">
              Challenges & Action Notes
            </label>
            <textarea
              id="rev-challenges"
              rows={2}
              value={challengesSummary}
              onChange={(e) => setChallengesSummary(e.target.value)}
              placeholder="Document equipment issues, support needs, or key observations..."
              className={inputClass}
            />
          </div>
          <div className="flex justify-end">
            <motion.button
              type="submit"
              disabled={busy}
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
            >
              {busy ? 'Saving...' : 'Save Weekly Review Snapshot'}
            </motion.button>
          </div>
        </form>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-bold text-[#1C3029]">Recorded Weekly Reviews</h3>
        {weeklyReviews.length === 0 ? (
          <EmptyState
            title="No weekly reviews recorded yet."
            description="Save a Friday accountability snapshot above to maintain a permanent weekly log."
          />
        ) : (
          weeklyReviews.map((rev) => (
            <div
              key={rev.id}
              className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 space-y-3 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#1C3029]">Week Ending {rev.weekEnding}</span>
                <span className="text-[#718177]">Recorded by {rev.createdByName}</span>
              </div>
              <div className="flex flex-wrap gap-4 text-xs font-mono-tabular text-[#718177]">
                <span>Assigned: {rev.tasksAssigned}</span>
                <span className="text-[#073B30] font-semibold">Approved: {rev.tasksApproved}</span>
                <span>Pending: {rev.tasksPending}</span>
                <span>Revisions: {rev.tasksRevision}</span>
                <span className={rev.tasksOverdue > 0 ? 'text-red-700 font-semibold' : ''}>
                  Overdue: {rev.tasksOverdue}
                </span>
              </div>
              {rev.challengesSummary && (
                <p className="text-xs text-[#1C3029]">
                  <strong className="text-[#073B30]">Challenges:</strong> {rev.challengesSummary}
                </p>
              )}
              {rev.sundayFocus && (
                <p className="text-xs text-[#1C3029]">
                  <strong className="text-[#073B30]">Sunday Focus:</strong> {rev.sundayFocus}
                </p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ---------------- MEETINGS VIEW ---------------- */
export function MeetingsView({
  meetings,
  users,
  canManage,
  onRefresh,
  onNotify,
}: {
  meetings: Meeting[];
  users: UserProfile[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState('');
  const [meetingTime, setMeetingTime] = useState('18:00');
  const [venue, setVenue] = useState('');
  const [agenda, setAgenda] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Active meeting notes editor
  const [editingMeetingId, setEditingMeetingId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [decisionsDraft, setDecisionsDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<'Scheduled' | 'Completed' | 'Cancelled'>('Scheduled');
  const [attendedIds, setAttendedIds] = useState<string[]>([]);

  // Action point form
  const [apDesc, setApDesc] = useState('');
  const [apAssignee, setApAssignee] = useState('');
  const [apDueDate, setApDueDate] = useState('');

  const activeMembers = users.filter((u) => u.isActive && u.role !== 'SUPER_ADMIN');

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/api/meetings', {
        method: 'POST',
        body: JSON.stringify({ title, meetingDate, meetingTime, venue, agenda }),
      });
      setTitle('');
      setMeetingDate('');
      setVenue('');
      setAgenda('');
      setShowNew(false);
      await onRefresh();
      onNotify('Media Team meeting scheduled.');
    } catch (err: any) {
      setError(err.message || 'Unable to schedule meeting.');
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (m: Meeting) => {
    setEditingMeetingId(m.id);
    setNotesDraft(m.notes);
    setDecisionsDraft(m.decisions);
    setStatusDraft(m.status);
    setAttendedIds(m.attendees.filter((a) => a.attended).map((a) => a.memberId));
  };

  const handleSaveNotes = async (meetingId: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/meetings/${meetingId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          notes: notesDraft,
          decisions: decisionsDraft,
          status: statusDraft,
          attendedMemberIds: attendedIds,
        }),
      });
      setEditingMeetingId(null);
      await onRefresh();
      onNotify('Meeting minutes and attendance saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddActionPoint = async (meetingId: string) => {
    if (!apDesc.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/api/meetings/${meetingId}/action-points`, {
        method: 'POST',
        body: JSON.stringify({
          description: apDesc.trim(),
          assignedTo: apAssignee || null,
          dueDate: apDueDate || null,
        }),
      });
      setApDesc('');
      setApAssignee('');
      setApDueDate('');
      await onRefresh();
      onNotify('Action point added.');
    } finally {
      setBusy(false);
    }
  };

  const handleConvertActionPoint = async (apId: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/action-points/${apId}/convert-to-task`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await onRefresh();
      onNotify('Action point converted into an assigned task.');
    } catch (err: any) {
      onNotify(err.message || 'Please assign a member before converting.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-[#1C3029]">Weekly Accountability Meetings</h2>
          <p className="text-xs text-[#718177] mt-0.5">
            Schedule Friday briefings, track attendance, record minutes, and convert action points into tasks.
          </p>
        </div>
        {canManage && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            transition={SF_MOTION.buttonTap}
            onClick={() => setShowNew(!showNew)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Schedule Meeting</span>
          </motion.button>
        )}
      </div>

      <AnimatePresence>
        {showNew && canManage && (
          <motion.form
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SF_MOTION.dropdown}
            onSubmit={handleSchedule}
            className="bg-[#FFFFFF] border border-[#78865A]/30 rounded-2xl p-6 space-y-4 shadow-xs"
          >
            <h3 className="text-sm font-bold text-[#1C3029]">New Media Team Meeting</h3>
            {error && <p className="text-xs text-red-700">{error}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="m-title" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Meeting Title
                </label>
                <input
                  id="m-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Friday Media Sync & Sunday Readiness Briefing"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="m-date" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Date
                </label>
                <input
                  id="m-date"
                  type="date"
                  required
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="m-time" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Time
                </label>
                <input
                  id="m-time"
                  type="time"
                  required
                  value={meetingTime}
                  onChange={(e) => setMeetingTime(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="m-venue" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Venue / Link
                </label>
                <input
                  id="m-venue"
                  type="text"
                  required
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="Media Control Room or Google Meet"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="m-agenda" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Agenda
                </label>
                <textarea
                  id="m-agenda"
                  rows={3}
                  value={agenda}
                  onChange={(e) => setAgenda(e.target.value)}
                  placeholder="Topics to cover..."
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNew(false)}
                className="px-3.5 py-2 rounded-xl border border-[#78865A]/35 text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] cursor-pointer"
              >
                Cancel
              </button>
              <motion.button
                type="submit"
                disabled={busy}
                whileTap={{ scale: 0.98 }}
                transition={SF_MOTION.buttonTap}
                className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
              >
                {busy ? 'Scheduling...' : 'Save Meeting'}
              </motion.button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {meetings.length === 0 ? (
        <EmptyState
          icon={Calendar}
          title="No meetings scheduled yet."
          description="Weekly Friday meetings and Sunday preparation briefings will appear here once scheduled."
        />
      ) : (
        <div className="space-y-4">
          {meetings.map((m) => {
            const isEditing = editingMeetingId === m.id;
            return (
              <div
                key={m.id}
                className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#718177] mb-1">
                      <Calendar className="w-3.5 h-3.5 text-[#78865A]" />
                      <span className="font-mono-tabular">
                        {m.meetingDate} at {m.meetingTime}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{m.venue}</span>
                      <span aria-hidden="true">·</span>
                      <StatusText status={m.status} />
                    </div>
                    <h3 className="text-base font-bold text-[#1C3029]">{m.title}</h3>
                  </div>

                  {canManage && !isEditing && (
                    <button
                      type="button"
                      onClick={() => openEditor(m)}
                      className="px-3.5 py-1.5 rounded-xl border border-[#073B30]/35 text-xs font-semibold text-[#073B30] hover:bg-[#DDF2E8]/45 transition-colors cursor-pointer"
                    >
                      Record Minutes & Attendance
                    </button>
                  )}
                </div>

                {m.agenda && (
                  <div className="text-xs text-[#1C3029]">
                    <p className="font-semibold text-[#718177] mb-1">Agenda</p>
                    <p className="whitespace-pre-line leading-relaxed">{m.agenda}</p>
                  </div>
                )}

                {isEditing && canManage ? (
                  <div className="p-4 rounded-xl bg-[#F5F3E9]/70 border border-[#78865A]/25 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-[#1C3029] mb-1">
                          Meeting Status
                        </label>
                        <select
                          value={statusDraft}
                          onChange={(e) => setStatusDraft(e.target.value as any)}
                          className={`w-full ${compactInputClass}`}
                        >
                          <option value="Scheduled">Scheduled</option>
                          <option value="Completed">Completed</option>
                          <option value="Cancelled">Cancelled</option>
                        </select>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#1C3029] mb-1">Attendance</p>
                        <div className="flex flex-wrap gap-2">
                          {m.attendees.map((att) => (
                            <label
                              key={att.id}
                              className="inline-flex items-center gap-1.5 text-xs bg-[#FFFFFF] px-2.5 py-1.5 rounded-lg border border-[#78865A]/25 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={attendedIds.includes(att.memberId)}
                                onChange={(e) => {
                                  if (e.target.checked) setAttendedIds([...attendedIds, att.memberId]);
                                  else setAttendedIds(attendedIds.filter((id) => id !== att.memberId));
                                }}
                                className="accent-[#073B30]"
                              />
                              <span>{att.memberName}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1C3029] mb-1">
                        Discussion Notes
                      </label>
                      <textarea
                        rows={2}
                        value={notesDraft}
                        onChange={(e) => setNotesDraft(e.target.value)}
                        className={`w-full ${compactInputClass}`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1C3029] mb-1">
                        Key Decisions
                      </label>
                      <textarea
                        rows={2}
                        value={decisionsDraft}
                        onChange={(e) => setDecisionsDraft(e.target.value)}
                        className={`w-full ${compactInputClass}`}
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingMeetingId(null)}
                        className="px-3.5 py-1.5 rounded-xl border border-[#78865A]/30 text-xs font-semibold bg-[#FFFFFF] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSaveNotes(m.id)}
                        className="px-3.5 py-1.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                      >
                        Save Minutes
                      </button>
                    </div>
                  </div>
                ) : (
                  (m.notes || m.decisions) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F5F3E9]/65 text-xs">
                      <div>
                        <p className="font-semibold text-[#718177] mb-1">Discussion Notes</p>
                        <p className="whitespace-pre-line text-[#1C3029]">{m.notes || '—'}</p>
                      </div>
                      <div>
                        <p className="font-semibold text-[#718177] mb-1">Decisions</p>
                        <p className="whitespace-pre-line text-[#1C3029]">{m.decisions || '—'}</p>
                      </div>
                    </div>
                  )
                )}

                {/* Action Points */}
                <div className="pt-3 border-t border-[#78865A]/15 space-y-2.5">
                  <p className="text-xs font-bold text-[#1C3029]">Action Points ({m.actionPoints.length})</p>
                  {m.actionPoints.map((ap) => (
                    <div
                      key={ap.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#F5F3E9]/45 border border-[#78865A]/20 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#1C3029]">{ap.description}</p>
                        <p className="text-[#718177]">
                          Owner: {ap.assignedToName || 'Unassigned'}
                          {ap.dueDate ? ` · Due ${ap.dueDate}` : ''}
                        </p>
                      </div>
                      {ap.convertedTaskId ? (
                        <span className="inline-flex items-center gap-1 text-[#073B30] font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Converted to Task</span>
                        </span>
                      ) : (
                        canManage && (
                          <button
                            type="button"
                            disabled={busy || !ap.assignedTo}
                            onClick={() => handleConvertActionPoint(ap.id)}
                            title={ap.assignedTo ? 'Convert into trackable task' : 'Assign an owner to convert'}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#174D3C] hover:bg-[#073B30] text-[#FFFFFF] text-xs font-semibold disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowRightCircle className="w-3.5 h-3.5" />
                            <span>Convert to Task</span>
                          </button>
                        )
                      )}
                    </div>
                  ))}

                  {canManage && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        type="text"
                        value={apDesc}
                        onChange={(e) => setApDesc(e.target.value)}
                        placeholder="Add action point..."
                        className={`flex-1 ${compactInputClass}`}
                      />
                      <select
                        aria-label="Action point owner"
                        value={apAssignee}
                        onChange={(e) => setApAssignee(e.target.value)}
                        className={compactInputClass}
                      >
                        <option value="">Assign owner</option>
                        {activeMembers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="Action point due date"
                        type="date"
                        value={apDueDate}
                        onChange={(e) => setApDueDate(e.target.value)}
                        className={compactInputClass}
                      />
                      <button
                        type="button"
                        disabled={busy || !apDesc.trim()}
                        onClick={() => handleAddActionPoint(m.id)}
                        className="px-3.5 py-2 rounded-xl border border-[#073B30]/35 text-xs font-semibold text-[#073B30] disabled:opacity-40 hover:bg-[#DDF2E8]/40 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------- SUNDAY PREPARATION VIEW ---------------- */
export function SundayPrepView({
  programmes,
  users,
  currentUser,
  canManage,
  onRefresh,
  onNotify,
}: {
  programmes: SundayProgramme[];
  users: UserProfile[];
  currentUser: UserProfile;
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [showNewProg, setShowNewProg] = useState(false);
  const [serviceDate, setServiceDate] = useState('');
  const [serviceTitle, setServiceTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  // Add responsibility state per programme
  const [respTitle, setRespTitle] = useState('');
  const [respCategory, setRespCategory] = useState('Graphics Preparation');
  const [respMemberId, setRespMemberId] = useState('');
  const [activeProgId, setActiveProgId] = useState<string | null>(null);

  const activeMembers = users.filter((u) => u.isActive && u.role !== 'SUPER_ADMIN');

  const handleCreateProg = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/sunday-programmes', {
        method: 'POST',
        body: JSON.stringify({ serviceDate, serviceTitle, notes }),
      });
      setServiceDate('');
      setServiceTitle('');
      setNotes('');
      setShowNewProg(false);
      await onRefresh();
      onNotify('Sunday service programme created.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddResponsibility = async (e: React.FormEvent, progId: string) => {
    e.preventDefault();
    if (!respTitle.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/api/sunday-programmes/${progId}/responsibilities`, {
        method: 'POST',
        body: JSON.stringify({
          title: respTitle.trim(),
          category: respCategory,
          assignedMemberId: respMemberId || null,
        }),
      });
      setRespTitle('');
      setRespMemberId('');
      setActiveProgId(null);
      await onRefresh();
      onNotify('Sunday responsibility assigned.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateRespStatus = async (respId: string, status: 'Pending' | 'In Progress' | 'Completed') => {
    setBusy(true);
    try {
      await apiRequest(`/api/sunday-responsibilities/${respId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
      onNotify(`Responsibility marked as ${status}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-[#1C3029]">Sunday Service Preparation</h2>
          <p className="text-xs text-[#718177] mt-0.5">
            Assign graphics, slides, camera, livestream, and audio-visual checks for upcoming services.
          </p>
        </div>
        {canManage && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            transition={SF_MOTION.buttonTap}
            onClick={() => setShowNewProg(!showNewProg)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Sunday Service</span>
          </motion.button>
        )}
      </div>

      <AnimatePresence>
        {showNewProg && canManage && (
          <motion.form
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SF_MOTION.dropdown}
            onSubmit={handleCreateProg}
            className="bg-[#FFFFFF] border border-[#78865A]/30 rounded-2xl p-6 space-y-4 shadow-xs"
          >
            <h3 className="text-sm font-bold text-[#1C3029]">Configure Upcoming Sunday Service</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="sp-date" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Sunday Date
                </label>
                <input
                  id="sp-date"
                  type="date"
                  required
                  value={serviceDate}
                  onChange={(e) => setServiceDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="sp-title" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Service Title
                </label>
                <input
                  id="sp-title"
                  type="text"
                  required
                  value={serviceTitle}
                  onChange={(e) => setServiceTitle(e.target.value)}
                  placeholder="e.g. Sunday Worship & Word Service"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="sp-notes" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Service Notes (Optional)
                </label>
                <input
                  id="sp-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Special theme, guest minister, or production notes..."
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewProg(false)}
                className="px-3.5 py-2 rounded-xl border border-[#78865A]/35 text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] cursor-pointer"
              >
                Cancel
              </button>
              <motion.button
                type="submit"
                disabled={busy}
                whileTap={{ scale: 0.98 }}
                transition={SF_MOTION.buttonTap}
                className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
              >
                {busy ? 'Creating...' : 'Create Service Plan'}
              </motion.button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {programmes.length === 0 ? (
        <EmptyState
          title="No upcoming Sunday service preparations configured yet."
          description="Create a Sunday service plan to assign graphics, slides, camera, and livestream responsibilities."
        />
      ) : (
        <div className="space-y-5">
          {programmes.map((prog) => {
            const outstanding = prog.responsibilities.filter((r) => r.status !== 'Completed').length;
            const readinessVal = prog.readinessPercentage ?? 0;
            return (
              <div
                key={prog.id}
                className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-mono-tabular text-[#78865A] font-semibold">
                      {prog.serviceDate} · {outstanding} outstanding
                    </p>
                    <h3 className="text-base font-bold text-[#1C3029] mt-0.5">{prog.serviceTitle}</h3>
                    {prog.notes && <p className="text-xs text-[#718177] mt-1">{prog.notes}</p>}
                  </div>
                  <div className="text-right min-w-[120px]">
                    <p className="text-[11px] font-semibold text-[#718177]">Readiness</p>
                    <p className="text-xl font-bold font-mono-tabular text-[#073B30] mb-1.5">
                      {prog.readinessPercentage === null ? '—' : `${prog.readinessPercentage}%`}
                    </p>
                    {prog.readinessPercentage !== null && (
                      <AnimatedProgressBar
                        value={readinessVal}
                        fillColor="#073B30"
                        trackColor="#DDF2E8"
                        heightClass="h-1.5"
                      />
                    )}
                  </div>
                </div>

                {prog.responsibilities.length === 0 ? (
                  <p className="text-xs text-[#718177] py-2">No responsibilities added to this service yet.</p>
                ) : (
                  <div className="divide-y divide-[#78865A]/15 border-t border-[#78865A]/15">
                    {prog.responsibilities.map((r) => {
                      const canUpdate = canManage || r.assignedMemberId === currentUser.id;
                      return (
                        <div
                          key={r.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[#1C3029]">{r.title}</p>
                            <p className="text-[#718177]">
                              {r.category} · Assigned to {r.assignedMemberName || 'Unassigned'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {canUpdate ? (
                              <select
                                aria-label={`Status for ${r.title}`}
                                value={r.status}
                                disabled={busy}
                                onChange={(e) => handleUpdateRespStatus(r.id, e.target.value as any)}
                                className={compactInputClass}
                              >
                                <option value="Pending">Pending</option>
                                <option value="In Progress">In Progress</option>
                                <option value="Completed">Completed</option>
                              </select>
                            ) : (
                              <StatusText status={r.status} />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {canManage &&
                  (activeProgId === prog.id ? (
                    <form
                      onSubmit={(e) => handleAddResponsibility(e, prog.id)}
                      className="pt-3 border-t border-[#78865A]/20 grid grid-cols-1 sm:grid-cols-4 gap-2"
                    >
                      <input
                        type="text"
                        required
                        value={respTitle}
                        onChange={(e) => setRespTitle(e.target.value)}
                        placeholder="Responsibility title..."
                        className={compactInputClass}
                      />
                      <select
                        value={respCategory}
                        onChange={(e) => setRespCategory(e.target.value)}
                        className={compactInputClass}
                      >
                        <option value="Graphics Preparation">Graphics Preparation</option>
                        <option value="Announcement Slides">Announcement Slides</option>
                        <option value="Presentation Preparation">Presentation Preparation</option>
                        <option value="Camera Readiness">Camera Readiness</option>
                        <option value="Livestream Checks">Livestream Checks</option>
                        <option value="Audio & Visual Equipment">Audio & Visual Equipment</option>
                        <option value="Media Documentation">Media Documentation</option>
                        <option value="Service Recording">Service Recording</option>
                      </select>
                      <select
                        value={respMemberId}
                        onChange={(e) => setRespMemberId(e.target.value)}
                        className={compactInputClass}
                      >
                        <option value="">Assign member</option>
                        {activeMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.fullName}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={busy}
                          className="flex-1 px-3 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveProgId(null)}
                          className="px-2.5 py-2 rounded-xl border border-[#78865A]/35 text-xs text-[#1C3029] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveProgId(prog.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Responsibility</span>
                    </button>
                  ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------- PROFILE & PASSWORD MANAGEMENT VIEW ---------------- */
export function ProfileView({
  user,
  onUpdated,
  onNotify,
}: {
  user: UserProfile;
  onUpdated: (user: UserProfile) => void;
  onNotify: (msg: string) => void;
}) {
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone);
  const [teamUnit, setTeamUnit] = useState(user.teamUnit);
  const [busy, setBusy] = useState(false);
  const [profileErr, setProfileErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwErr, setPwErr] = useState('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErr('');
    setBusy(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone, teamUnit }),
      });
      onUpdated(res.user);
      onNotify('Profile updated.');
    } catch (err: any) {
      setProfileErr(err.message || 'Unable to update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr('');
    const check = validatePasswordStrength(newPassword);
    if (!check.valid) {
      setPwErr(check.error || 'Password is too weak.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('Password changed successfully.');
    } catch (err: any) {
      setPwErr(err.message || 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <form
        onSubmit={handleSaveProfile}
        className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs"
      >
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-[#78865A]" />
          <h2 className="text-base font-bold text-[#1C3029]">Profile Information</h2>
        </div>
        {profileErr && <p className="text-xs text-red-700">{profileErr}</p>}
        <div>
          <label htmlFor="prof-name" className="block text-xs font-semibold text-[#1C3029] mb-1">
            Full Name
          </label>
          <input
            id="prof-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#1C3029] mb-1">Email Address</label>
          <input
            type="email"
            disabled
            value={user.email}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#78865A]/25 bg-[#F5F3E9] text-sm text-[#718177]"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-phone" className="block text-xs font-semibold text-[#1C3029] mb-1">
              Phone
            </label>
            <input
              id="prof-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="prof-unit" className="block text-xs font-semibold text-[#1C3029] mb-1">
              Media Unit
            </label>
            <input
              id="prof-unit"
              type="text"
              value={teamUnit}
              onChange={(e) => setTeamUnit(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        <motion.button
          type="submit"
          disabled={busy}
          whileTap={{ scale: 0.98 }}
          transition={SF_MOTION.buttonTap}
          className="px-4 py-2.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
        >
          Save Profile
        </motion.button>
      </form>

      <form
        onSubmit={handleChangePassword}
        className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs"
      >
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#78865A]" />
          <h2 className="text-base font-bold text-[#1C3029]">Change Password</h2>
        </div>
        {pwErr && <p className="text-xs text-red-700">{pwErr}</p>}
        <div>
          <label htmlFor="cur-pw" className="block text-xs font-semibold text-[#1C3029] mb-1">
            Current Password
          </label>
          <input
            id="cur-pw"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="new-pw" className="block text-xs font-semibold text-[#1C3029] mb-1">
            New Password
          </label>
          <input
            id="new-pw"
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="conf-pw" className="block text-xs font-semibold text-[#1C3029] mb-1">
            Confirm New Password
          </label>
          <input
            id="conf-pw"
            type="password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={inputClass}
          />
        </div>
        <motion.button
          type="submit"
          disabled={busy}
          whileTap={{ scale: 0.98 }}
          transition={SF_MOTION.buttonTap}
          className="px-4 py-2.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
        >
          Update Password
        </motion.button>
      </form>
    </div>
  );
}
