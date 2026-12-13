import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Copy,
  FileBarChart2,
  LayoutDashboard,
  Plus,
  PlusSquare,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { ShellLayout, type NavItem } from './ShellLayout';
import {
  EmptyState,
  MeetingsView,
  NotificationsView,
  ProfileView,
  ReportsView,
  SundayPrepView,
  WeeklyReviewsView,
} from './SharedModules';
import { StatusText, TaskDetailDrawer } from './TaskDetailDrawer';
import { apiRequest, readFileAsBase64 } from '../utils/apiClient';
import { calculateTaskStats, getEffectiveTaskStatus } from '../utils/serveflowLogic';
import type { DepartmentTask, TaskPriority, UserProfile, WorkspacePayload } from '../types';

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
  const reviewQueue = workspace.tasks.filter((t) => t.status === 'Submitted for Review');
  const unreadNotifs = workspace.notifications.filter((n) => !n.isRead).length;

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'tasks', label: 'Tasks', icon: CheckSquare },
    { id: 'assign-tasks', label: 'Assign Tasks', icon: PlusSquare },
    { id: 'team-members', label: 'Team Members', icon: Users },
    { id: 'review-submissions', label: 'Review Submissions', icon: ClipboardCheck, badge: reviewQueue.length },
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
      const res = await apiRequest<{ activationLink: string | null }>('/api/users', {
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
      onNotify('Media Team member added.');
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

      {inviteLink && (
        <div className="mb-5 p-4 rounded-2xl bg-[#FFFDF5] border border-[#657442] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#354629]">Member Activation Link</p>
            <p className="text-xs font-mono-tabular truncate mt-0.5">{inviteLink}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(inviteLink);
                onNotify('Activation link copied.');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#354629] text-[#FFFDF5] text-xs font-semibold"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
            <button type="button" onClick={() => setInviteLink(null)} className="px-2.5 py-1.5 rounded-lg border border-[#A8B28B]/45 text-xs">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* HOD DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#657442]">Head of Department · {workspace.department.name}</p>
              <h2 className="text-xl font-extrabold text-[#292D25] mt-0.5">Welcome back, {user.fullName}</h2>
              <p className="text-xs text-[#292D25]/70 mt-1">
                Coordinate team responsibilities, review submissions, and track Sunday readiness.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('assign-tasks')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#354629] hover:bg-[#29361F] text-[#FFFDF5] text-xs font-semibold shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Assign Task</span>
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Total Assigned</p>
              <p className="text-2xl font-bold font-mono-tabular mt-1">{stats.total}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">In Progress</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#657442] mt-1">{stats.inProgress}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Submitted</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#354629] mt-1">{stats.submittedForReview}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Approved</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#354629] mt-1">{stats.approved}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Revision Needed</p>
              <p className="text-2xl font-bold font-mono-tabular text-amber-700 mt-1">{stats.revisionRequired}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Overdue</p>
              <p className="text-2xl font-bold font-mono-tabular text-red-700 mt-1">{stats.overdue}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Review Queue */}
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#292D25]">Review Queue</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('review-submissions')}
                  className="text-xs font-semibold text-[#354629] hover:underline"
                >
                  Open Queue ({reviewQueue.length})
                </button>
              </div>
              {reviewQueue.length === 0 ? (
                <p className="text-xs text-[#292D25]/65 py-4">Submitted tasks will appear here.</p>
              ) : (
                <div className="divide-y divide-[#A8B28B]/20">
                  {reviewQueue.slice(0, 4).map((t) => (
                    <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#292D25] truncate">{t.title}</p>
                        <p className="text-[11px] text-[#292D25]/65">Submitted by {t.assignedToName}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedTask(t)}
                        className="px-3 py-1.5 rounded-lg bg-[#354629] text-[#FFFDF5] text-xs font-semibold shrink-0"
                      >
                        Review
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Member Performance Overview */}
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#292D25]">Member Responsibility Overview</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('team-members')}
                  className="text-xs font-semibold text-[#354629] hover:underline"
                >
                  All Members
                </button>
              </div>
              {activeMembers.length === 0 ? (
                <p className="text-xs text-[#292D25]/65 py-4">No Media Team members registered yet.</p>
              ) : (
                <div className="divide-y divide-[#A8B28B]/20">
                  {activeMembers.slice(0, 5).map((m) => {
                    const mStats = calculateTaskStats(workspace.tasks.filter((t) => t.assignedToId === m.id));
                    return (
                      <div key={m.id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-semibold text-[#292D25]">{m.fullName}</p>
                          <p className="text-[#292D25]/60">{m.teamUnit}</p>
                        </div>
                        <div className="font-mono-tabular text-right">
                          <span className="text-[#354629] font-semibold">{mStats.approved} approved</span>
                          <span className="text-[#292D25]/50"> / {mStats.total} assigned</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TASKS LIST */}
      {activeTab === 'tasks' && (
        <div className="space-y-5">
          <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Filter by member"
                value={filterMember}
                onChange={(e) => setFilterMember(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-xs"
              >
                <option value="ALL">All Members</option>
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>{m.fullName}</option>
                ))}
              </select>
              <select
                aria-label="Filter by status"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-xs"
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
                className="px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-xs"
              >
                <option value="ALL">All Priorities</option>
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => onSelectTab('assign-tasks')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#354629] text-[#FFFDF5] text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>New Task</span>
            </button>
          </div>

          {filteredTasks.length === 0 ? (
            <EmptyState
              title="You don't have any assigned tasks yet."
              description="Create and assign a Media Team task to begin tracking deadlines and submissions."
              action={
                <button
                  type="button"
                  onClick={() => onSelectTab('assign-tasks')}
                  className="px-4 py-2 rounded-xl bg-[#354629] text-[#FFFDF5] text-xs font-semibold"
                >
                  Assign First Task
                </button>
              }
            />
          ) : (
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F7F5E9] text-[#292D25]/70 font-semibold">
                    <tr>
                      <th className="px-5 py-3">Task</th>
                      <th className="px-5 py-3">Assigned Member</th>
                      <th className="px-5 py-3">Priority</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Deadline</th>
                      <th className="px-5 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#A8B28B]/20">
                    {filteredTasks.map((t) => (
                      <tr key={t.id} className="hover:bg-[#F7F5E9]/60">
                        <td className="px-5 py-3.5 font-semibold text-[#292D25]">{t.title}</td>
                        <td className="px-5 py-3.5 text-[#292D25]/80">{t.assignedToName || 'Unassigned'}</td>
                        <td className="px-5 py-3.5">{t.priority}</td>
                        <td className="px-5 py-3.5">
                          <StatusText status={getEffectiveTaskStatus(t)} />
                        </td>
                        <td className="px-5 py-3.5 font-mono-tabular">{t.deadline.slice(0, 10)}</td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedTask(t)}
                            className="px-3 py-1.5 rounded-lg border border-[#657442] text-[#354629] font-semibold hover:bg-white"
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
        <form onSubmit={handleAssignTask} className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-6 space-y-5 max-w-3xl">
          <div>
            <h2 className="text-base font-bold text-[#292D25]">Create & Assign Media Team Task</h2>
            <p className="text-xs text-[#292D25]/65">
              Assign responsibilities to one or more Media Team members with clear instructions and deadlines.
            </p>
          </div>

          <div>
            <label htmlFor="t-title" className="block text-xs font-semibold mb-1">Task Title</label>
            <input
              id="t-title"
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Design Sunday Service Announcement Slides"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#A8B28B]/55 bg-white text-sm"
            />
          </div>

          <div>
            <label htmlFor="t-desc" className="block text-xs font-semibold mb-1">Description</label>
            <textarea
              id="t-desc"
              rows={3}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              placeholder="Describe deliverables and scope..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#A8B28B]/55 bg-white text-sm"
            />
          </div>

          <div>
            <label htmlFor="t-inst" className="block text-xs font-semibold mb-1">Instructions & Technical Notes</label>
            <textarea
              id="t-inst"
              rows={2}
              value={taskInstructions}
              onChange={(e) => setTaskInstructions(e.target.value)}
              placeholder="Resolution, aspect ratio, microphone checks, or branding notes..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#A8B28B]/55 bg-white text-sm"
            />
          </div>

          <div>
            <p className="text-xs font-semibold mb-2">Assign To Media Team Member(s)</p>
            {activeMembers.length === 0 ? (
              <p className="text-xs text-amber-800">
                No active members found. Add a member in Team Members first.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeMembers.map((m) => (
                  <label
                    key={m.id}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white border border-[#A8B28B]/40 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedMemberIds.includes(m.id)}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedMemberIds([...selectedMemberIds, m.id]);
                        else setSelectedMemberIds(selectedMemberIds.filter((id) => id !== m.id));
                      }}
                    />
                    <span className="font-semibold text-[#292D25]">{m.fullName}</span>
                    <span className="text-[#292D25]/60">({m.teamUnit})</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="t-priority" className="block text-xs font-semibold mb-1">Priority</label>
              <select
                id="t-priority"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm"
              >
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
            <div>
              <label htmlFor="t-start" className="block text-xs font-semibold mb-1">Start Date</label>
              <input
                id="t-start"
                type="date"
                required
                value={taskStart}
                onChange={(e) => setTaskStart(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm"
              />
            </div>
            <div>
              <label htmlFor="t-deadline" className="block text-xs font-semibold mb-1">Deadline</label>
              <input
                id="t-deadline"
                type="date"
                required
                value={taskDeadline}
                onChange={(e) => setTaskDeadline(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label htmlFor="t-file" className="block text-xs font-semibold mb-1">Reference File (Optional, max 5MB)</label>
              <input
                id="t-file"
                type="file"
                onChange={(e) => setRefFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-[#292D25]"
              />
            </div>
            <div className="flex items-center gap-3 pt-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                />
                <span>Recurring Task</span>
              </label>
              {isRecurring && (
                <select
                  value={recurrencePattern}
                  onChange={(e) => setRecurrencePattern(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#A8B28B]/55 bg-white text-xs"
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
              className="px-4 py-2 rounded-xl border border-[#A8B28B]/45 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-xl bg-[#354629] hover:bg-[#29361F] text-[#FFFDF5] text-xs font-semibold"
            >
              {busy ? 'Assigning...' : 'Create & Assign Task'}
            </button>
          </div>
        </form>
      )}

      {/* TEAM MEMBERS */}
      {activeTab === 'team-members' && (
        <div className="space-y-6">
          <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#292D25]">Media Team Members</h2>
              <p className="text-xs text-[#292D25]/65">
                View Media Team roster, sub-units, and current task workloads.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddMember(!showAddMember)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#354629] text-[#FFFDF5] text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>Add Team Member</span>
            </button>
          </div>

          {showAddMember && (
            <form onSubmit={handleAddMember} className="bg-[#FFFDF5] border border-[#A8B28B]/45 rounded-2xl p-6 space-y-4">
              <h3 className="text-sm font-bold text-[#292D25]">Invite New Media Team Member</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="hod-member-name" className="block text-xs font-semibold mb-1">Full Name</label>
                  <input id="hod-member-name" type="text" required value={memberName} onChange={(e) => setMemberName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm" />
                </div>
                <div>
                  <label htmlFor="hod-member-email" className="block text-xs font-semibold mb-1">Email</label>
                  <input id="hod-member-email" type="email" required value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm" />
                </div>
                <div>
                  <label htmlFor="hod-member-phone" className="block text-xs font-semibold mb-1">Phone</label>
                  <input id="hod-member-phone" type="tel" value={memberPhone} onChange={(e) => setMemberPhone(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm" />
                </div>
                <div>
                  <label htmlFor="hod-member-unit" className="block text-xs font-semibold mb-1">Unit</label>
                  <select id="hod-member-unit" value={memberUnit} onChange={(e) => setMemberUnit(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm">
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
                <button type="button" onClick={() => setShowAddMember(false)} className="px-3.5 py-2 rounded-xl border border-[#A8B28B]/45 text-xs font-semibold">Cancel</button>
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#354629] text-[#FFFDF5] text-xs font-semibold">Invite Member</button>
              </div>
            </form>
          )}

          {teamMembers.length === 0 ? (
            <EmptyState
              title="No Media Team members added yet."
              description="Add Media Team members above to start assigning tasks and coordinating Sunday service preparation."
            />
          ) : (
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F7F5E9] text-[#292D25]/70 font-semibold">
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
                  <tbody className="divide-y divide-[#A8B28B]/20">
                    {teamMembers.map((m) => {
                      const mStats = calculateTaskStats(workspace.tasks.filter((t) => t.assignedToId === m.id));
                      return (
                        <tr key={m.id}>
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-[#292D25]">{m.fullName}</p>
                            <p className="text-[#292D25]/60">{m.email}</p>
                          </td>
                          <td className="px-5 py-3.5">{m.teamUnit}</td>
                          <td className="px-5 py-3.5 font-semibold text-[#354629]">{m.role}</td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular">{mStats.total}</td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#354629] font-semibold">{mStats.approved}</td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular">{mStats.pending + mStats.inProgress + mStats.submittedForReview}</td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-red-700">{mStats.overdue}</td>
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
              title="Submitted tasks will appear here."
              description="When Media Team members submit completed work for review, they will queue here for your verification."
            />
          ) : (
            reviewQueue.map((t) => {
              const latest = t.submissions[0];
              return (
                <div key={t.id} className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[#292D25]/65">
                      <span>{t.assignedToName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.priority} Priority</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        Submitted {latest ? new Date(latest.submittedAt).toLocaleString() : ''}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#292D25]">{t.title}</h3>
                    {latest?.summaryNote && (
                      <p className="text-xs text-[#292D25]/80">{latest.summaryNote}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTask(t)}
                    className="px-4 py-2 rounded-xl bg-[#354629] hover:bg-[#29361F] text-[#FFFDF5] text-xs font-semibold shrink-0"
                  >
                    Inspect & Review
                  </button>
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

      {activeTaskSelected && (
        <TaskDetailDrawer
          task={activeTaskSelected}
          currentUser={user}
          users={workspace.users}
          allowFileUploads={workspace.settings.allowMemberFileUploads}
          onClose={() => setSelectedTask(null)}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}
    </ShellLayout>
  );
}
