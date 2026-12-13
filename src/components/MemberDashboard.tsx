import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  LayoutDashboard,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import { ShellLayout, type NavItem } from './ShellLayout';
import {
  EmptyState,
  MeetingsView,
  NotificationsView,
  ProfileView,
  SundayPrepView,
} from './SharedModules';
import { StatusText, TaskDetailDrawer } from './TaskDetailDrawer';
import { calculateTaskStats, getEffectiveTaskStatus } from '../utils/serveflowLogic';
import type { DepartmentTask, UserProfile, WorkspacePayload } from '../types';

export function MemberDashboard({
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
  const [statusFilter, setStatusFilter] = useState('ALL');

  const myTasks = workspace.tasks; // already server-scoped to this member
  const stats = calculateTaskStats(myTasks);
  const unreadNotifs = workspace.notifications.filter((n) => !n.isRead).length;

  const upcomingTasks = myTasks.filter((t) => {
    const eff = getEffectiveTaskStatus(t);
    return eff !== 'Approved' && eff !== 'Cancelled';
  });
  const submittedTasks = myTasks.filter((t) => t.status === 'Submitted for Review');
  const approvedTasks = myTasks.filter((t) => t.status === 'Approved');

  const navItems: NavItem[] = [
    { id: 'my-dashboard', label: 'My Dashboard', icon: LayoutDashboard },
    { id: 'my-tasks', label: 'My Tasks', icon: CheckSquare, badge: upcomingTasks.length },
    { id: 'upcoming-tasks', label: 'Upcoming Tasks', icon: Clock },
    { id: 'submitted-tasks', label: 'Submitted Tasks', icon: Send },
    { id: 'approved-tasks', label: 'Approved Tasks', icon: CheckCircle2 },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifs },
    { id: 'meetings', label: 'Meetings', icon: Calendar },
    { id: 'sunday-preparation', label: 'Sunday Preparation', icon: Sparkles },
    { id: 'my-profile', label: 'My Profile', icon: User },
  ];

  const activeTaskSelected = selectedTask
    ? myTasks.find((t) => t.id === selectedTask.id) || null
    : null;

  const renderTaskList = (list: DepartmentTask[], emptyTitle: string, emptyDesc: string) => {
    if (list.length === 0) {
      return <EmptyState title={emptyTitle} description={emptyDesc} />;
    }
    return (
      <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl divide-y divide-[#A8B28B]/20">
        {list.map((t) => {
          const eff = getEffectiveTaskStatus(t);
          const latestSub = t.submissions[0];
          return (
            <div
              key={t.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F7F5E9]/50 transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#292D25]/65">
                  <StatusText status={eff} />
                  <span aria-hidden="true">·</span>
                  <span>{t.priority} Priority</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Due {t.deadline.slice(0, 10)}</span>
                </div>
                <h3 className="text-sm font-bold text-[#292D25]">{t.title}</h3>
                {t.description && (
                  <p className="text-xs text-[#292D25]/70 line-clamp-2">{t.description}</p>
                )}
                {t.status === 'Revision Required' && latestSub?.reviewFeedback && (
                  <p className="text-xs text-amber-800 pt-1">
                    HOD Feedback: {latestSub.reviewFeedback}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedTask(t)}
                className="px-4 py-2 rounded-xl bg-[#354629] hover:bg-[#29361F] text-[#FFFDF5] text-xs font-semibold shrink-0"
              >
                Open Task
              </button>
            </div>
          );
        })}
      </div>
    );
  };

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
      {/* MY DASHBOARD */}
      {activeTab === 'my-dashboard' && (
        <div className="space-y-6">
          <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-6">
            <p className="text-xs font-semibold text-[#657442]">
              {workspace.department.name} · {user.teamUnit}
            </p>
            <h2 className="text-xl font-extrabold text-[#292D25] mt-0.5">
              Welcome back, {user.fullName}
            </h2>
            <p className="text-xs text-[#292D25]/70 mt-1">
              Review your Media Team responsibilities, submit deliverables for HOD review, and prepare for Sunday service.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Assigned to Me</p>
              <p className="text-2xl font-bold font-mono-tabular mt-1">{stats.total}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Due Today</p>
              <p className="text-2xl font-bold font-mono-tabular text-amber-700 mt-1">{stats.dueToday}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Upcoming</p>
              <p className="text-2xl font-bold font-mono-tabular mt-1">{upcomingTasks.length}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">In Progress</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#657442] mt-1">{stats.inProgress}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Awaiting Review</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#354629] mt-1">{stats.submittedForReview}</p>
            </div>
            <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4">
              <p className="text-[11px] font-semibold text-[#292D25]/65">Approved</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#354629] mt-1">{stats.approved}</p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#292D25]">Active Responsibilities</h3>
              <button
                type="button"
                onClick={() => onSelectTab('my-tasks')}
                className="text-xs font-semibold text-[#354629] hover:underline"
              >
                View all tasks
              </button>
            </div>
            {renderTaskList(
              upcomingTasks.slice(0, 5),
              "You don't have any assigned tasks yet.",
              'When your Head of Department assigns Media Team tasks to you, they will appear here.'
            )}
          </div>
        </div>
      )}

      {/* MY TASKS */}
      {activeTab === 'my-tasks' && (
        <div className="space-y-5">
          <div className="bg-[#FFFDF5] border border-[#A8B28B]/35 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[#292D25]">All My Tasks ({myTasks.length})</h2>
            <select
              aria-label="Filter tasks by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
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
          </div>

          {renderTaskList(
            myTasks.filter((t) => statusFilter === 'ALL' || getEffectiveTaskStatus(t) === statusFilter),
            "You don't have any assigned tasks yet.",
            'Tasks assigned to you by the Media Team HOD will appear here.'
          )}
        </div>
      )}

      {/* UPCOMING TASKS */}
      {activeTab === 'upcoming-tasks' && (
        <div className="space-y-4">
          <h2 className="text-sm font-bold text-[#292D25]">Upcoming & Active Deadlines</h2>
          {renderTaskList(
            upcomingTasks,
            "You don't have any assigned tasks yet.",
            'No upcoming deadlines are currently pending.'
          )}
        </div>
      )}

      {/* SUBMITTED TASKS */}
      {activeTab === 'submitted-tasks' && (
        <div className="space-y-4">
          <h2 className="text-sm font-bold text-[#292D25]">Awaiting HOD Review</h2>
          {renderTaskList(
            submittedTasks,
            'Submitted tasks will appear here.',
            'Once you submit completed work for HOD verification, it will appear here until reviewed.'
          )}
        </div>
      )}

      {/* APPROVED TASKS */}
      {activeTab === 'approved-tasks' && (
        <div className="space-y-4">
          <h2 className="text-sm font-bold text-[#292D25]">Approved Deliverables</h2>
          {renderTaskList(
            approvedTasks,
            'No approved tasks yet.',
            'Tasks verified and approved by your Head of Department will appear here.'
          )}
        </div>
      )}

      {/* NOTIFICATIONS */}
      {activeTab === 'notifications' && (
        <NotificationsView
          notifications={workspace.notifications}
          onRefresh={onRefresh}
          onNavigateTab={(tab) => onSelectTab(tab)}
        />
      )}

      {/* MEETINGS */}
      {activeTab === 'meetings' && (
        <MeetingsView
          meetings={workspace.meetings}
          users={workspace.users}
          canManage={false}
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
          canManage={false}
          onRefresh={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* MY PROFILE */}
      {activeTab === 'my-profile' && (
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
