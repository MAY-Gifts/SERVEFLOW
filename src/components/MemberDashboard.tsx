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
import { motion } from 'motion/react';
import {
  AnimatedCounter,
  AnimatedProgressBar,
  EmptyState,
  SF_MOTION,
  StaggerCard,
  StaggerGrid,
  StatusText,
} from './DesignSystem';
import { ShellLayout, type NavItem } from './ShellLayout';
import {
  MeetingsView,
  NotificationsView,
  ProfileView,
  SundayPrepView,
} from './SharedModules';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { getUpcomingDeadlines } from '../utils/dashboardAnalytics';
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

  const myTasks = workspace.tasks; // server-scoped to this member
  const stats = calculateTaskStats(myTasks);
  const unreadNotifs = workspace.notifications.filter((n) => !n.isRead).length;
  const upcomingDeadlines = getUpcomingDeadlines(myTasks, 4);

  const upcomingTasks = myTasks.filter((t) => {
    const eff = getEffectiveTaskStatus(t);
    return eff !== 'Approved' && eff !== 'Cancelled';
  });
  const submittedTasks = myTasks.filter((t) => t.status === 'Submitted for Review');
  const approvedTasks = myTasks.filter((t) => t.status === 'Approved');

  const navItems: NavItem[] = [
    { id: 'my-dashboard', label: 'My Dashboard', mobileLabel: 'Home', icon: LayoutDashboard },
    { id: 'my-tasks', label: 'My Tasks', mobileLabel: 'Tasks', icon: CheckSquare, badge: upcomingTasks.length },
    { id: 'upcoming-tasks', label: 'Upcoming Tasks', mobileLabel: 'Upcoming', icon: Clock },
    { id: 'submitted-tasks', label: 'Submitted Tasks', mobileLabel: 'Submitted', icon: Send },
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
      return <EmptyState icon={CheckSquare} title={emptyTitle} description={emptyDesc} />;
    }
    return (
      <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl divide-y divide-[#78865A]/15 overflow-hidden shadow-xs">
        {list.map((t) => {
          const eff = getEffectiveTaskStatus(t);
          const latestSub = t.submissions[0];
          return (
            <div
              key={t.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F5F3E9]/55 transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#718177]">
                  <StatusText status={eff} />
                  <span aria-hidden="true">·</span>
                  <span>{t.priority} Priority</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Due {t.deadline.slice(0, 10)}</span>
                </div>
                <h3 className="text-sm font-bold text-[#1C3029]">{t.title}</h3>
                {t.description && (
                  <p className="text-xs text-[#718177] line-clamp-2">{t.description}</p>
                )}
                {t.status === 'Revision Required' && latestSub?.reviewFeedback && (
                  <p className="text-xs text-amber-800 pt-1">
                    HOD Feedback: {latestSub.reviewFeedback}
                  </p>
                )}
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                transition={SF_MOTION.buttonTap}
                onClick={() => setSelectedTask(t)}
                className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold shrink-0 transition-colors cursor-pointer"
              >
                Open Task
              </motion.button>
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
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 shadow-xs">
            <p className="text-xs font-semibold text-[#78865A]">
              {workspace.department.name} · {user.teamUnit}
            </p>
            <h2 className="text-xl font-extrabold text-[#1C3029] mt-0.5">
              Welcome back, {user.fullName}
            </h2>
            <p className="text-xs text-[#718177] mt-1">
              Review your Media Team responsibilities, submit deliverables for HOD review, and prepare for Sunday service.
            </p>
          </div>

          <StaggerGrid className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Assigned to Me</p>
              <p className="text-2xl font-bold text-[#1C3029] mt-1">
                <AnimatedCounter value={stats.total} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Due Today</p>
              <p className="text-2xl font-bold text-amber-700 mt-1">
                <AnimatedCounter value={stats.dueToday} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Upcoming</p>
              <p className="text-2xl font-bold text-[#1C3029] mt-1">
                <AnimatedCounter value={upcomingTasks.length} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">In Progress</p>
              <p className="text-2xl font-bold text-[#78865A] mt-1">
                <AnimatedCounter value={stats.inProgress} />
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-[#718177]">Awaiting Review</p>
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
          </StaggerGrid>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Completion Progress</h3>
                <span className="text-sm font-mono-tabular font-bold text-[#073B30]">
                  {stats.completionRate === null ? '—' : `${stats.completionRate}%`}
                </span>
              </div>
              {stats.total === 0 ? (
                <p className="text-xs text-[#718177] py-2">
                  Progress will display here once tasks are assigned to you.
                </p>
              ) : (
                <div className="space-y-3">
                  <AnimatedProgressBar
                    value={stats.completionRate ?? 0}
                    fillColor="#073B30"
                    trackColor="#DDF2E8"
                    heightClass="h-2.5"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#718177] font-mono-tabular">
                    <span>{stats.approved} approved</span>
                    <span>{stats.submittedForReview} in review</span>
                    <span className={stats.overdue > 0 ? 'text-red-700 font-semibold' : ''}>
                      {stats.overdue} overdue
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Upcoming Deadlines</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('upcoming-tasks')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {upcomingDeadlines.length === 0 ? (
                <p className="text-xs text-[#718177] py-2">No upcoming deadlines pending right now.</p>
              ) : (
                <div className="divide-y divide-[#78865A]/15">
                  {upcomingDeadlines.map((t) => (
                    <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1C3029] truncate">{t.title}</p>
                        <p className="text-[#718177] font-mono-tabular mt-0.5">
                          Due {t.deadline.slice(0, 10)} · {t.priority} Priority
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedTask(t)}
                        className="px-3 py-1.5 rounded-lg border border-[#073B30]/30 text-[#073B30] font-semibold hover:bg-[#DDF2E8]/45 transition-colors cursor-pointer shrink-0"
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#1C3029]">Active Responsibilities</h3>
              <button
                type="button"
                onClick={() => onSelectTab('my-tasks')}
                className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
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
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <h2 className="text-sm font-bold text-[#1C3029]">All My Tasks ({myTasks.length})</h2>
            <select
              aria-label="Filter tasks by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-xs text-[#1C3029]"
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
          <h2 className="text-sm font-bold text-[#1C3029]">Upcoming & Active Deadlines</h2>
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
          <h2 className="text-sm font-bold text-[#1C3029]">Awaiting HOD Review</h2>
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
          <h2 className="text-sm font-bold text-[#1C3029]">Approved Deliverables</h2>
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
