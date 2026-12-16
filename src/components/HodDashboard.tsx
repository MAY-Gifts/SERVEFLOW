import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Copy,
  FileBarChart2,
  LayoutDashboard,
  Plus,
  PlusSquare,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AnimatedCounter,
  EmptyState,
  SF_MOTION,
  StaggerCard,
  StaggerGrid,
  StatusDistributionChart,
  StatusText,
  TeamWorkloadBars,
} from './DesignSystem';
import { ShellLayout, type NavItem } from './ShellLayout';
import {
  MeetingsView,
  NotificationsView,
  ProfileView,
  ReportsView,
  SundayPrepView,
  WeeklyReviewsView,
} from './SharedModules';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { apiRequest, readFileAsBase64 } from '../utils/apiClient';
import {
  buildMemberWorkloads,
  buildRecentActivityFeed,
  buildStatusBreakdown,
  buildUpcomingSchedule,
} from '../utils/dashboardAnalytics';
import { calculateTaskStats, getEffectiveTaskStatus } from '../utils/serveflowLogic';
import type { DepartmentTask, TaskPriority, UserProfile, WorkspacePayload } from '../types';

const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-sm text-[#1C3029] placeholder:text-[#718177]/65 transition-colors focus:outline-none focus:border-[#073B30] focus:ring-2 focus:ring-[#073B30]/15';

const filterSelectClass =
  'px-3 py-2 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-xs text-[#1C3029] focus:outline-none focus:border-[#073B30]';

export function HodDashboard({
  user,
  workspace,
  activeTab,
  onSelectTab,
  onRefresh,
  onProfileUpdate,
  onLogout,
  onNotify,
}: {
  user: UserProfile;
  workspace: WorkspacePayload;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onRefresh: () => Promise<void>;
  onProfileUpdate: (u: UserProfile) => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}) {
  const [selectedTask, setSelectedTask] = useState<DepartmentTask | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Task filtering
  const [filterMember, setFilterMember] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterPriority, setFilterPriority] = useState('ALL');

  // Create Task state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskInstructions, setTaskInstructions] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('Normal');
  const [taskStart, setTaskStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [taskDeadline, setTaskDeadline] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrencePattern, setRecurrencePattern] = useState('Weekly');
  const [refFile, setRefFile] = useState<File | null>(null);

  // Add Member state (HOD can add MEMBER only — never SUPER_ADMIN)
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberUnit, setMemberUnit] = useState('Graphics & Visuals');
  const [inviteLink, setInviteLink] = useState<string | null>(null);

  const teamMembers = workspace.users.filter((u) => u.role !== 'SUPER_ADMIN');
  const activeMembers = teamMembers.filter((u) => u.isActive);
  const stats = calculateTaskStats(workspace.tasks);
  const statusBreakdown = buildStatusBreakdown(workspace.tasks);
  const memberWorkloads = buildMemberWorkloads(workspace.users, workspace.tasks);
  const upcomingSchedule = buildUpcomingSchedule(workspace.meetings, workspace.sundayProgrammes, 4);
  const activityFeed = buildRecentActivityFeed(workspace.tasks, workspace.auditLogs, workspace.meetings, 4);
  const reviewQueue = workspace.tasks.filter((t) => t.status === 'Submitted for Review');
  const unreadNotifs = workspace.notifications.filter((n) => !n.isRead).length;

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'tasks', label: 'Tasks', icon: CheckSquare },
    { id: 'assign-tasks', label: 'Assign Tasks', mobileLabel: 'Assign', icon: PlusSquare },
    { id: 'team-members', label: 'Team Members', mobileLabel: 'Team', icon: Users },
    { id: 'review-submissions', label: 'Review Submissions', mobileLabel: 'Reviews', icon: ClipboardCheck, badge: reviewQueue.length },
    { id: 'weekly-reviews', label: 'Weekly Reviews', icon: CheckCircle2 },
    { id: 'meetings', label: 'Meetings', icon: Calendar },
    { id: 'sunday-preparation', label: 'Sunday Preparation', icon: Sparkles },
    { id: 'reports', label: 'Reports', icon: FileBarChart2 },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifs },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  const handleAssignTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (selectedMemberIds.length === 0) {
      setError('Select at least one Media Team member to assign this task.');
      return;
    }
    setBusy(true);
    try {
      let attachmentPayload: { fileName: string; mimeType: string; base64Data: string } | undefined;
      if (refFile) {
        attachmentPayload = await readFileAsBase64(refFile);
      }
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle.trim(),
          description: taskDesc.trim(),
          instructions: taskInstructions.trim(),
          priority: taskPriority,
          startDate: taskStart,
          deadline: taskDeadline,
          assignedToIds: selectedMemberIds,
          isRecurring,
          recurrencePattern: isRecurring ? recurrencePattern : null,
          attachment: attachmentPayload,
        }),
      });
      setTaskTitle('');
      setTaskDesc('');
      setTaskInstructions('');
      setTaskDeadline('');
      setSelectedMemberIds([]);
      setRefFile(null);
      await onRefresh();
      onNotify('Task assigned successfully.');
      onSelectTab('tasks');
    } catch (err: any) {
      setError(err.message || 'Unable to assign task.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInviteLink(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ activationLink: string | null; emailSent?: boolean; emailError?: string | null }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: memberName.trim(),
          email: memberEmail.trim(),
          phone: memberPhone.trim(),
          role: 'MEMBER',
          teamUnit: memberUnit,
        }),
      });
      setMemberName('');
      setMemberEmail('');
      setMemberPhone('');
      setShowAddMember(false);
      if (res.activationLink) {
        setInviteLink(`${window.location.origin}${res.activationLink}`);
      }
      await onRefresh();
      onNotify(res.emailSent ? 'Media Team member added. Invitation email sent.' : 'Media Team member added, but invitation email was not sent.');
    } catch (err: any) {
      setError(err.message || 'Unable to add team member.');
    } finally {
      setBusy(false);
    }
  };

  const filteredTasks = workspace.tasks.filter((t) => {
    const eff = getEffectiveTaskStatus(t);
    if (filterMember !== 'ALL' && t.assignedToId !== filterMember) return false;
    if (filterStatus !== 'ALL' && eff !== filterStatus) return false;
    if (filterPriority !== 'ALL' && t.priority !== filterPriority) return false;
    return true;
  });

  const activeTaskSelected = selectedTask
    ? workspace.tasks.find((t) => t.id === selectedTask.id) || null
    : null;

  return (
    <ShellLayout
      user={user}
      organizationName={workspace.organization.name}
      departmentName={workspace.department.name}
      navItems={navItems}
      activeTab={activeTab}
      unreadNotifications={unreadNotifs}
      onSelectTab={onSelectTab}
      onOpenNotifications={() => onSelectTab('notifications')}
      onLogout={onLogout}
    >
      {error && (
        <div role="alert" className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      <AnimatePresence>
        {inviteLink && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SF_MOTION.dropdown}
            className="mb-5 p-4 rounded-2xl bg-[#DDF2E8]/60 border border-[#073B30]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#073B30]">Member Activation Link</p>
              <p className="text-xs font-mono-tabular text-[#1C3029] truncate mt-0.5">{inviteLink}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(inviteLink);
                  onNotify('Activation link copied.');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#073B30] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={() => setInviteLink(null)}
                className="px-2.5 py-1.5 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-xs font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* HOD DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div>
              <p className="text-xs font-semibold text-[#78865A]">
                Head of Department · {workspace.department.name}
              </p>
              <h2 className="text-xl font-extrabold text-[#1C3029] mt-0.5">
                Welcome back, {user.fullName}
              </h2>
              <p className="text-xs text-[#718177] mt-1">
                Coordinate team responsibilities, review submissions, and track Sunday readiness.
              </p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              onClick={() => onSelectTab('assign-tasks')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Assign Task</span>
            </motion.button>
          </div>

          <StaggerGrid className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Total Assigned</p>
              <p className="text-2xl font-bold text-[#1C3029] mt-1">
                <AnimatedCounter value={stats.total} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">In Progress</p>
              <p className="text-2xl font-bold text-[#78865A] mt-1">
                <AnimatedCounter value={stats.inProgress} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Submitted</p>
              <p className="text-2xl font-bold text-[#174D3C] mt-1">
                <AnimatedCounter value={stats.submittedForReview} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Approved</p>
              <p className="text-2xl font-bold text-[#073B30] mt-1">
                <AnimatedCounter value={stats.approved} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Revision Needed</p>
              <p className="text-2xl font-bold text-amber-700 mt-1">
                <AnimatedCounter value={stats.revisionRequired} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Overdue</p>
              <p className="text-2xl font-bold text-red-700 mt-1">
                <AnimatedCounter value={stats.overdue} />
              </p>
            </StaggerCard>
          </StaggerGrid>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Task Status Distribution */}
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Department Task Distribution</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('reports')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  Open Reports
                </button>
              </div>
              <StatusDistributionChart items={statusBreakdown} />
            </div>

            {/* Member Workload Overview */}
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Member Workload & Completion</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('team-members')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  All Members
                </button>
              </div>
              <TeamWorkloadBars workloads={memberWorkloads} limit={5} />
            </div>

            {/* Review Queue */}
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Review Queue</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('review-submissions')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  Open Queue ({reviewQueue.length})
                </button>
              </div>
              {reviewQueue.length === 0 ? (
                <p className="text-xs text-[#718177] py-4">Submitted tasks will appear here.</p>
              ) : (
                <div className="divide-y divide-[#78865A]/15">
                  {reviewQueue.slice(0, 4).map((t) => (
                    <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1C3029] truncate">{t.title}</p>
                        <p className="text-[11px] text-[#718177]">Submitted by {t.assignedToName}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedTask(t)}
                        className="px-3.5 py-1.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                      >
                        Review
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Upcoming Schedules & Recent Team Activity */}
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Upcoming Schedule & Activity</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('sunday-preparation')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  Sunday Prep
                </button>
              </div>
              {upcomingSchedule.length === 0 && activityFeed.length === 0 ? (
                <p className="text-xs text-[#718177] py-4">
                  Scheduled meetings, Sunday preparations, and task updates will appear here.
                </p>
              ) : (
                <div className="space-y-3">
                  {upcomingSchedule.slice(0, 3).map((sch) => (
                    <div
                      key={sch.id}
                      className="flex items-center justify-between gap-3 text-xs p-3 rounded-xl bg-[#F5F3E9]/60 border border-[#78865A]/15"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1C3029] truncate">{sch.title}</p>
                        <p className="text-[11px] text-[#718177] truncate">
                          <span className="font-mono-tabular">{sch.date}</span> · {sch.meta}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-[#073B30] shrink-0">
                        {sch.statusLabel}
                      </span>
                    </div>
                  ))}
                  {activityFeed.slice(0, 3).map((act) => (
                    <div key={act.id} className="flex items-start gap-2.5 text-xs pt-1">
                      <Clock className="w-3.5 h-3.5 text-[#78865A] mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-[#1C3029] truncate">{act.title}</p>
                        <p className="text-[11px] text-[#718177] truncate">{act.subtitle}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TASKS LIST */}
      {activeTab === 'tasks' && (
        <div className="space-y-5">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Filter by member"
                value={filterMember}
                onChange={(e) => setFilterMember(e.target.value)}
                className={filterSelectClass}
              >
                <option value="ALL">All Members</option>
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by status"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className={filterSelectClass}
              >
                <option value="ALL">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="Submitted for Review">Submitted for Review</option>
                <option value="Revision Required">Revision Required</option>
                <option value="Approved">Approved</option>
                <option value="Overdue">Overdue</option>
              </select>
              <select
                aria-label="Filter by priority"
                value={filterPriority}
                onChange={(e) => setFilterPriority(e.target.value)}
                className={filterSelectClass}
              >
                <option value="ALL">All Priorities</option>
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              onClick={() => onSelectTab('assign-tasks')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Task</span>
            </motion.button>
          </div>

          {filteredTasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="You don't have any assigned tasks yet."
              description="Create and assign a Media Team task to begin tracking deadlines and submissions."
              action={
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  transition={SF_MOTION.buttonTap}
                  onClick={() => onSelectTab('assign-tasks')}
                  className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                >
                  Assign First Task
                </motion.button>
              }
            />
          ) : (
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F3E9]/80 text-[#718177] font-semibold">
                    <tr>
                      <th className="px-5 py-3">Task</th>
                      <th className="px-5 py-3">Assigned Member</th>
                      <th className="px-5 py-3">Priority</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Deadline</th>
                      <th className="px-5 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#78865A]/15">
                    {filteredTasks.map((t) => (
                      <tr key={t.id} className="hover:bg-[#F5F3E9]/50 transition-colors">
                        <td className="px-5 py-3.5 font-semibold text-[#1C3029]">{t.title}</td>
                        <td className="px-5 py-3.5 text-[#718177]">{t.assignedToName || 'Unassigned'}</td>
                        <td className="px-5 py-3.5 text-[#1C3029]">{t.priority}</td>
                        <td className="px-5 py-3.5">
                          <StatusText status={getEffectiveTaskStatus(t)} />
                        </td>
                        <td className="px-5 py-3.5 font-mono-tabular text-[#1C3029]">
                          {t.deadline.slice(0, 10)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedTask(t)}
                            className="px-3.5 py-1.5 rounded-xl border border-[#073B30]/35 text-[#073B30] font-semibold hover:bg-[#DDF2E8]/45 transition-colors cursor-pointer"
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ASSIGN TASKS */}
      {activeTab === 'assign-tasks' && (
        <form
          onSubmit={handleAssignTask}
          className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-5 max-w-3xl shadow-xs"
        >
          <div>
            <h2 className="text-base font-bold text-[#1C3029]">Create & Assign Media Team Task</h2>
            <p className="text-xs text-[#718177] mt-0.5">
              Assign responsibilities to one or more Media Team members with clear instructions and deadlines.
            </p>
          </div>

          <div>
            <label htmlFor="t-title" className="block text-xs font-semibold text-[#1C3029] mb-1">
              Task Title
            </label>
            <input
              id="t-title"
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Design Sunday Service Announcement Slides"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="t-desc" className="block text-xs font-semibold text-[#1C3029] mb-1">
              Description
            </label>
            <textarea
              id="t-desc"
              rows={3}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              placeholder="Describe deliverables and scope..."
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="t-inst" className="block text-xs font-semibold text-[#1C3029] mb-1">
              Instructions & Technical Notes
            </label>
            <textarea
              id="t-inst"
              rows={2}
              value={taskInstructions}
              onChange={(e) => setTaskInstructions(e.target.value)}
              placeholder="Resolution, aspect ratio, microphone checks, or branding notes..."
              className={inputClass}
            />
          </div>

          <div>
            <p className="text-xs font-semibold text-[#1C3029] mb-2">Assign To Media Team Member(s)</p>
            {activeMembers.length === 0 ? (
              <p className="text-xs text-amber-800">
                No active members found. Add a member in Team Members first.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeMembers.map((m) => {
                  const checked = selectedMemberIds.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#DDF2E8]/45 border-[#073B30] text-[#073B30]'
                          : 'bg-[#FFFFFF] border-[#78865A]/30 text-[#1C3029] hover:bg-[#F5F3E9]/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedMemberIds([...selectedMemberIds, m.id]);
                          else setSelectedMemberIds(selectedMemberIds.filter((id) => id !== m.id));
                        }}
                        className="accent-[#073B30]"
                      />
                      <span className="font-semibold">{m.fullName}</span>
                      <span className="text-[#718177]">({m.teamUnit})</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="t-priority" className="block text-xs font-semibold text-[#1C3029] mb-1">
                Priority
              </label>
              <select
                id="t-priority"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                className={inputClass}
              >
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
            <div>
              <label htmlFor="t-start" className="block text-xs font-semibold text-[#1C3029] mb-1">
                Start Date
              </label>
              <input
                id="t-start"
                type="date"
                required
                value={taskStart}
                onChange={(e) => setTaskStart(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="t-deadline" className="block text-xs font-semibold text-[#1C3029] mb-1">
                Deadline
              </label>
              <input
                id="t-deadline"
                type="date"
                required
                value={taskDeadline}
                onChange={(e) => setTaskDeadline(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label htmlFor="t-file" className="block text-xs font-semibold text-[#1C3029] mb-1">
                Reference File (Optional, max 5MB)
              </label>
              <input
                id="t-file"
                type="file"
                onChange={(e) => setRefFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-[#1C3029] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#DDF2E8] file:text-[#073B30] file:font-semibold"
              />
            </div>
            <div className="flex items-center gap-3 pt-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1C3029] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="accent-[#073B30]"
                />
                <span>Recurring Task</span>
              </label>
              {isRecurring && (
                <select
                  value={recurrencePattern}
                  onChange={(e) => setRecurrencePattern(e.target.value)}
                  className={filterSelectClass}
                >
                  <option value="Weekly">Weekly</option>
                  <option value="Bi-Weekly">Bi-Weekly</option>
                  <option value="Monthly">Monthly</option>
                </select>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => onSelectTab('tasks')}
              className="px-4 py-2 rounded-xl border border-[#78865A]/35 text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] cursor-pointer"
            >
              Cancel
            </button>
            <motion.button
              type="submit"
              disabled={busy}
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              className="px-5 py-2.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
            >
              {busy ? 'Assigning...' : 'Create & Assign Task'}
            </motion.button>
          </div>
        </form>
      )}

      {/* TEAM MEMBERS */}
      {activeTab === 'team-members' && (
        <div className="space-y-6">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
            <div>
              <h2 className="text-base font-bold text-[#1C3029]">Media Team Members</h2>
              <p className="text-xs text-[#718177] mt-0.5">
                View Media Team roster, sub-units, and current task workloads.
              </p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              onClick={() => setShowAddMember(!showAddMember)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Team Member</span>
            </motion.button>
          </div>

          <AnimatePresence>
            {showAddMember && (
              <motion.form
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
                onSubmit={handleAddMember}
                className="bg-[#FFFFFF] border border-[#78865A]/30 rounded-2xl p-6 space-y-4 shadow-xs"
              >
                <h3 className="text-sm font-bold text-[#1C3029]">Invite New Media Team Member</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label htmlFor="hod-member-name" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Full Name
                    </label>
                    <input
                      id="hod-member-name"
                      type="text"
                      required
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="hod-member-email" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Email
                    </label>
                    <input
                      id="hod-member-email"
                      type="email"
                      required
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="hod-member-phone" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Phone
                    </label>
                    <input
                      id="hod-member-phone"
                      type="tel"
                      value={memberPhone}
                      onChange={(e) => setMemberPhone(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="hod-member-unit" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Unit
                    </label>
                    <select
                      id="hod-member-unit"
                      value={memberUnit}
                      onChange={(e) => setMemberUnit(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Graphics & Visuals">Graphics & Visuals</option>
                      <option value="Projection & Slides">Projection & Slides</option>
                      <option value="Livestream & Broadcast">Livestream & Broadcast</option>
                      <option value="Camera Operations">Camera Operations</option>
                      <option value="Audio-Visual Technical">Audio-Visual Technical</option>
                      <option value="Media Documentation">Media Documentation</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddMember(false)}
                    className="px-3.5 py-2 rounded-xl border border-[#78865A]/35 text-xs font-semibold text-[#1C3029] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                  >
                    Invite Member
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {teamMembers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No Media Team members added yet."
              description="Add Media Team members above to start assigning tasks and coordinating Sunday service preparation."
            />
          ) : (
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F3E9]/80 text-[#718177] font-semibold">
                    <tr>
                      <th className="px-5 py-3">Member</th>
                      <th className="px-5 py-3">Unit</th>
                      <th className="px-5 py-3">Role</th>
                      <th className="px-5 py-3 text-right">Assigned</th>
                      <th className="px-5 py-3 text-right">Approved</th>
                      <th className="px-5 py-3 text-right">Pending</th>
                      <th className="px-5 py-3 text-right">Overdue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#78865A]/15">
                    {teamMembers.map((m) => {
                      const mStats = calculateTaskStats(workspace.tasks.filter((t) => t.assignedToId === m.id));
                      return (
                        <tr key={m.id} className="hover:bg-[#F5F3E9]/45 transition-colors">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-[#1C3029]">{m.fullName}</p>
                            <p className="text-[#718177]">{m.email}</p>
                          </td>
                          <td className="px-5 py-3.5 text-[#1C3029]">{m.teamUnit}</td>
                          <td className="px-5 py-3.5 font-semibold text-[#073B30]">{m.role}</td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular">{mStats.total}</td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#073B30] font-semibold">
                            {mStats.approved}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular">
                            {mStats.pending + mStats.inProgress + mStats.submittedForReview}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-red-700">
                            {mStats.overdue}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* REVIEW SUBMISSIONS */}
      {activeTab === 'review-submissions' && (
        <div className="space-y-4">
          {reviewQueue.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="Submitted tasks will appear here."
              description="When Media Team members submit completed work for review, they will queue here for your verification."
            />
          ) : (
            reviewQueue.map((t) => {
              const latest = t.submissions[0];
              return (
                <div
                  key={t.id}
                  className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs hover:bg-[#F5F3E9]/35 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#718177]">
                      <span className="font-semibold text-[#1C3029]">{t.assignedToName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.priority} Priority</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        Submitted {latest ? new Date(latest.submittedAt).toLocaleString() : ''}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#1C3029]">{t.title}</h3>
                    {latest?.summaryNote && (
                      <p className="text-xs text-[#718177]">{latest.summaryNote}</p>
                    )}
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    transition={SF_MOTION.buttonTap}
                    onClick={() => setSelectedTask(t)}
                    className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                  >
                    Inspect & Review
                  </motion.button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* WEEKLY REVIEWS */}
      {activeTab === 'weekly-reviews' && (
        <WeeklyReviewsView
          weeklyReviews={workspace.weeklyReviews}
          tasks={workspace.tasks}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* MEETINGS */}
      {activeTab === 'meetings' && (
        <MeetingsView
          meetings={workspace.meetings}
          users={workspace.users}
          canManage={true}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* SUNDAY PREPARATION */}
      {activeTab === 'sunday-preparation' && (
        <SundayPrepView
          programmes={workspace.sundayProgrammes}
          users={workspace.users}
          currentUser={user}
          canManage={true}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* REPORTS */}
      {activeTab === 'reports' && (
        <ReportsView
          organizationName={workspace.organization.name}
          departmentName={workspace.department.name}
          tasks={workspace.tasks}
          users={workspace.users}
        />
      )}

      {/* NOTIFICATIONS */}
      {activeTab === 'notifications' && (
        <NotificationsView
          notifications={workspace.notifications}
          onRefresh={onRefresh}
          onNavigateTab={(tab) => onSelectTab(tab === 'my-tasks' ? 'tasks' : tab)}
        />
      )}

      {/* PROFILE */}
      {activeTab === 'profile' && (
        <ProfileView user={user} onUpdated={onProfileUpdate} onNotify={onNotify} />
      )}

      <TaskDetailDrawer
        task={activeTaskSelected}
        currentUser={user}
        users={workspace.users}
        allowFileUploads={workspace.settings.allowMemberFileUploads}
        onClose={() => setSelectedTask(null)}
        onRefresh={onRefresh}
        onNotify={onNotify}
      />
    </ShellLayout>
  );
}
