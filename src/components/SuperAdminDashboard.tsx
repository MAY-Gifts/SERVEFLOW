import React, { useState } from 'react';
import {
  Activity,
  Bell,
  CheckSquare,
  ClipboardList,
  Copy,
  FileBarChart2,
  LayoutDashboard,
  Plus,
  Settings as SettingsIcon,
  Shield,
  UserCog,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AnimatedCounter,
  ConfirmDialog,
  EmptyState,
  SF_MOTION,
  StaggerCard,
  StaggerGrid,
  StatusDistributionChart,
  StatusText,
  TeamWorkloadBars,
} from './DesignSystem';
import { ShellLayout, type NavItem } from './ShellLayout';
import { NotificationsView, ReportsView } from './SharedModules';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { apiRequest } from '../utils/apiClient';
import { buildMemberWorkloads, buildStatusBreakdown } from '../utils/dashboardAnalytics';
import { calculateTaskStats, getEffectiveTaskStatus } from '../utils/serveflowLogic';
import type { DepartmentTask, RoleCode, UserProfile, WorkspacePayload } from '../types';

const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-sm text-[#1C3029] placeholder:text-[#718177]/65 transition-colors focus:outline-none focus:border-[#073B30] focus:ring-2 focus:ring-[#073B30]/15';

export function SuperAdminDashboard({
  user,
  workspace,
  activeTab,
  onSelectTab,
  onRefresh,
  onLogout,
  onNotify,
}: {
  user: UserProfile;
  workspace: WorkspacePayload;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}) {
  const [selectedTask, setSelectedTask] = useState<DepartmentTask | null>(null);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [confirmToggleUser, setConfirmToggleUser] = useState<UserProfile | null>(null);

  // User provisioning form state
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<RoleCode>('MEMBER');
  const [newUnit, setNewUnit] = useState('Graphics & Visuals');
  const [initialPassword, setInitialPassword] = useState('');
  const [generatedLink, setGeneratedLink] = useState<{ label: string; url: string } | null>(null);

  // Edit user state
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editRole, setEditRole] = useState<RoleCode>('MEMBER');

  // HOD appointment state
  const [appointUserId, setAppointUserId] = useState('');
  const [demotePrevHod, setDemotePrevHod] = useState(true);

  // Task filter state
  const [taskSearch, setTaskSearch] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState('ALL');

  // Settings state (Church & Department Configuration only)
  const [orgName, setOrgName] = useState(workspace.organization.name);
  const [orgAddress, setOrgAddress] = useState(workspace.organization.address);
  const [orgEmail, setOrgEmail] = useState(workspace.organization.contactEmail);
  const [orgPhone, setOrgPhone] = useState(workspace.organization.contactPhone);
  const [allowUploads, setAllowUploads] = useState(workspace.settings.allowMemberFileUploads);
  const [requireApproval, setRequireApproval] = useState(workspace.settings.requireHodApproval);
  const [fridayDay, setFridayDay] = useState(workspace.settings.fridayReviewDay);
  const [sundayTime, setSundayTime] = useState(workspace.settings.defaultSundayServiceTime);

  const unreadNotifs = workspace.notifications.filter((n) => !n.isRead).length;
  const stats = calculateTaskStats(workspace.tasks);
  const statusBreakdown = buildStatusBreakdown(workspace.tasks);
  const memberWorkloads = buildMemberWorkloads(workspace.users, workspace.tasks);
  const activeUsersCount = workspace.users.filter((u) => u.isActive).length;
  const currentHods = workspace.users.filter((u) => u.role === 'HOD' && u.isActive);

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'user-management', label: 'User Management', mobileLabel: 'Users', icon: Users },
    { id: 'hod-management', label: 'HOD Management', mobileLabel: 'HOD', icon: UserCog },
    { id: 'media-team', label: 'Media Team', mobileLabel: 'Team', icon: Shield },
    { id: 'task-overview', label: 'Task Overview', icon: CheckSquare },
    { id: 'reports', label: 'Reports', icon: FileBarChart2 },
    { id: 'audit-logs', label: 'Audit Logs', icon: ClipboardList },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifs },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
  ];

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    setGeneratedLink(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ activationLink: string | null; emailSent?: boolean; emailError?: string | null }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newFullName.trim(),
          email: newEmail.trim(),
          phone: newPhone.trim(),
          role: newRole,
          teamUnit: newUnit.trim(),
          initialPassword: initialPassword.trim() || undefined,
        }),
      });
      setNewFullName('');
      setNewEmail('');
      setNewPhone('');
      setInitialPassword('');
      setShowCreateUser(false);
      if (res.activationLink) {
        setGeneratedLink({
          label: 'Account Activation Link (share securely with user)',
          url: `${window.location.origin}${res.activationLink}`,
        });
      }
      await onRefresh();
      onNotify(res.activationLink ? (res.emailSent ? 'User created. Invitation email sent.' : 'User created. Email was not sent; use the activation link shown.') : 'User account created.');
    } catch (err: any) {
      setErrMsg(err.message || 'Unable to create user.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setBusy(true);
    setErrMsg('');
    try {
      await apiRequest(`/api/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editName,
          phone: editPhone,
          teamUnit: editUnit,
          role: editRole,
        }),
      });
      setEditingUser(null);
      await onRefresh();
      onNotify('User profile updated.');
    } catch (err: any) {
      setErrMsg(err.message || 'Unable to update user.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!confirmToggleUser) return;
    const target = confirmToggleUser;
    setBusy(true);
    setErrMsg('');
    try {
      await apiRequest(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !target.isActive }),
      });
      setConfirmToggleUser(null);
      await onRefresh();
      onNotify(target.isActive ? 'Account deactivated.' : 'Account reactivated.');
    } catch (err: any) {
      setErrMsg(err.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetAccess = async (target: UserProfile) => {
    setBusy(true);
    setErrMsg('');
    try {
      const res = await apiRequest<{ resetLink: string; emailSent?: boolean; emailError?: string | null }>(`/api/users/${target.id}/reset-access`, {
        method: 'POST',
      });
      setGeneratedLink({
        label: `Password Reset Link for ${target.fullName}`,
        url: `${window.location.origin}${res.resetLink}`,
      });
      await onRefresh();
      onNotify(res.emailSent ? 'Password reset email sent.' : 'Password reset link generated, but email was not sent.');
    } catch (err: any) {
      setErrMsg(err.message || 'Unable to issue reset link.');
    } finally {
      setBusy(false);
    }
  };

  const handleAppointHod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appointUserId) return;
    setBusy(true);
    setErrMsg('');
    try {
      await apiRequest('/api/hod/appoint', {
        method: 'POST',
        body: JSON.stringify({ userId: appointUserId, demotePrevious: demotePrevHod }),
      });
      setAppointUserId('');
      await onRefresh();
      onNotify('Media Team HOD appointment updated.');
    } catch (err: any) {
      setErrMsg(err.message || 'Unable to appoint HOD.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          organizationName: orgName,
          address: orgAddress,
          contactEmail: orgEmail,
          contactPhone: orgPhone,
          allowMemberFileUploads: allowUploads,
          requireHodApproval: requireApproval,
          fridayReviewDay: fridayDay,
          defaultSundayServiceTime: sundayTime,
        }),
      });
      await onRefresh();
      onNotify('Application settings saved.');
    } finally {
      setBusy(false);
    }
  };

  const activeTaskSelected = selectedTask
    ? workspace.tasks.find((t) => t.id === selectedTask.id) || null
    : null;

  const filteredTasks = workspace.tasks.filter((t) => {
    const eff = getEffectiveTaskStatus(t);
    const matchStatus = taskStatusFilter === 'ALL' || eff === taskStatusFilter;
    const matchQuery =
      !taskSearch.trim() ||
      t.title.toLowerCase().includes(taskSearch.toLowerCase()) ||
      (t.assignedToName || '').toLowerCase().includes(taskSearch.toLowerCase());
    return matchStatus && matchQuery;
  });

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
      {errMsg && (
        <div role="alert" className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {errMsg}
        </div>
      )}

      <AnimatePresence>
        {generatedLink && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SF_MOTION.dropdown}
            className="mb-5 p-4 rounded-2xl bg-[#DDF2E8]/60 border border-[#073B30]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#073B30]">{generatedLink.label}</p>
              <p className="text-xs font-mono-tabular text-[#1C3029] truncate mt-0.5">{generatedLink.url}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(generatedLink.url);
                  onNotify('Link copied to clipboard.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#073B30] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Link</span>
              </button>
              <button
                type="button"
                onClick={() => setGeneratedLink(null)}
                className="px-2.5 py-1.5 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-xs font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div>
              <p className="text-xs font-semibold text-[#78865A]">Super Administrator Console</p>
              <h2 className="text-xl font-extrabold text-[#1C3029] mt-0.5">
                {workspace.organization.name} — {workspace.department.name}
              </h2>
              <p className="text-xs text-[#718177] mt-1">
                Live platform metrics derived from verified database records.
              </p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              onClick={() => {
                onSelectTab('user-management');
                setShowCreateUser(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Invite Media Team User</span>
            </motion.button>
          </div>

          <StaggerGrid className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Registered Members</p>
              <p className="text-2xl font-bold text-[#1C3029] mt-1">
                <AnimatedCounter value={workspace.users.length} />
              </p>
              <p className="text-[11px] text-[#718177] mt-1">
                {activeUsersCount} active {activeUsersCount === 1 ? 'account' : 'accounts'}
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Total Tasks</p>
              <p className="text-2xl font-bold text-[#1C3029] mt-1">
                <AnimatedCounter value={stats.total} />
              </p>
              <p className="text-[11px] text-[#718177] mt-1">
                {stats.approved} approved · {stats.pending + stats.inProgress} active
              </p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Awaiting HOD Review</p>
              <p className="text-2xl font-bold text-[#174D3C] mt-1">
                <AnimatedCounter value={stats.submittedForReview} />
              </p>
              <p className="text-[11px] text-[#718177] mt-1">Pending verification</p>
            </StaggerCard>
            <StaggerCard className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 shadow-xs">
              <p className="text-xs font-semibold text-[#718177]">Overdue Tasks</p>
              <p className="text-2xl font-bold text-red-700 mt-1">
                <AnimatedCounter value={stats.overdue} />
              </p>
              <p className="text-[11px] text-[#718177] mt-1">
                {stats.completionRate === null ? 'No completion data yet' : `${stats.completionRate}% approved`}
              </p>
            </StaggerCard>
          </StaggerGrid>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Department Task Distribution</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('task-overview')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  Inspect Tasks
                </button>
              </div>
              <StatusDistributionChart items={statusBreakdown} />
            </div>

            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Team Workload Overview</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('media-team')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  Media Team
                </button>
              </div>
              <TeamWorkloadBars workloads={memberWorkloads} limit={5} />
            </div>

            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Current Media Team Leadership</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('hod-management')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  Manage HOD
                </button>
              </div>
              {currentHods.length === 0 ? (
                <p className="text-xs text-[#718177]">
                  No Head of Department appointed yet. Use HOD Management to appoint one.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {currentHods.map((h) => (
                    <div
                      key={h.id}
                      className="p-3.5 rounded-xl bg-[#F5F3E9]/70 border border-[#78865A]/15 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#1C3029]">{h.fullName}</p>
                        <p className="text-[#718177]">
                          {h.email} · {h.teamUnit}
                        </p>
                      </div>
                      <span className="font-semibold text-[#073B30]">HOD</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C3029]">Recent Audit Events</h3>
                <button
                  type="button"
                  onClick={() => onSelectTab('audit-logs')}
                  className="text-xs font-semibold text-[#073B30] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {workspace.auditLogs.length === 0 ? (
                <p className="text-xs text-[#718177]">No administrative events recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#78865A]/15">
                  {workspace.auditLogs.slice(0, 5).map((log) => (
                    <div key={log.id} className="text-xs py-2.5 first:pt-0 last:pb-0">
                      <p className="font-semibold text-[#1C3029]">{log.details}</p>
                      <p className="text-[#718177] font-mono-tabular mt-0.5">
                        {log.action} · {new Date(log.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* USER MANAGEMENT */}
      {activeTab === 'user-management' && (
        <div className="space-y-6">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
            <div>
              <h2 className="text-base font-bold text-[#1C3029]">User & Access Provisioning</h2>
              <p className="text-xs text-[#718177] mt-0.5">
                Invite Media Team members, assign roles, reset access, or deactivate accounts.
              </p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              onClick={() => setShowCreateUser(!showCreateUser)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create / Invite User</span>
            </motion.button>
          </div>

          <AnimatePresence>
            {showCreateUser && (
              <motion.form
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
                onSubmit={handleCreateUser}
                className="bg-[#FFFFFF] border border-[#78865A]/30 rounded-2xl p-6 space-y-4 shadow-xs"
              >
                <h3 className="text-sm font-bold text-[#1C3029]">Provision New Media Team Account</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="cu-name" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Full Name
                    </label>
                    <input
                      id="cu-name"
                      type="text"
                      required
                      value={newFullName}
                      onChange={(e) => setNewFullName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="cu-email" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Email Address
                    </label>
                    <input
                      id="cu-email"
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="cu-phone" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Phone (Optional)
                    </label>
                    <input
                      id="cu-phone"
                      type="tel"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="cu-role" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Role
                    </label>
                    <select
                      id="cu-role"
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as RoleCode)}
                      className={inputClass}
                    >
                      <option value="MEMBER">Media Team Member</option>
                      <option value="HOD">Head of Department (HOD)</option>
                      <option value="SUPER_ADMIN">Super Administrator</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cu-unit" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Media Unit
                    </label>
                    <select
                      id="cu-unit"
                      value={newUnit}
                      onChange={(e) => setNewUnit(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Graphics & Visuals">Graphics & Visuals</option>
                      <option value="Projection & Slides">Projection & Slides</option>
                      <option value="Livestream & Broadcast">Livestream & Broadcast</option>
                      <option value="Camera Operations">Camera Operations</option>
                      <option value="Audio-Visual Technical">Audio-Visual Technical</option>
                      <option value="Media Documentation">Media Documentation</option>
                      <option value="Leadership">Leadership</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cu-pw" className="block text-xs font-semibold text-[#1C3029] mb-1">
                      Temporary Password (Optional)
                    </label>
                    <input
                      id="cu-pw"
                      type="password"
                      value={initialPassword}
                      onChange={(e) => setInitialPassword(e.target.value)}
                      placeholder="Leave blank for activation link"
                      className={inputClass}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateUser(false)}
                    className="px-3.5 py-2 rounded-xl border border-[#78865A]/35 text-xs font-semibold text-[#1C3029] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                  >
                    {busy ? 'Creating...' : 'Provision Account'}
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {editingUser && (
              <motion.form
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SF_MOTION.dropdown}
                onSubmit={handleSaveEditUser}
                className="bg-[#FFFFFF] border border-[#073B30]/35 rounded-2xl p-6 space-y-4 shadow-xs"
              >
                <h3 className="text-sm font-bold text-[#1C3029]">Edit User: {editingUser.fullName}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#1C3029] mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1C3029] mb-1">Phone</label>
                    <input
                      type="tel"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1C3029] mb-1">Unit</label>
                    <input
                      type="text"
                      value={editUnit}
                      onChange={(e) => setEditUnit(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1C3029] mb-1">Role</label>
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as RoleCode)}
                      className={inputClass}
                    >
                      <option value="MEMBER">MEMBER</option>
                      <option value="HOD">HOD</option>
                      <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="px-3.5 py-2 rounded-xl border border-[#78865A]/35 text-xs font-semibold text-[#1C3029] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F3E9]/80 text-[#718177] font-semibold">
                  <tr>
                    <th className="px-5 py-3">Name & Email</th>
                    <th className="px-5 py-3">Role</th>
                    <th className="px-5 py-3">Media Unit</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#78865A]/15">
                  {workspace.users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#F5F3E9]/45 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#1C3029]">{u.fullName}</p>
                        <p className="text-[#718177]">{u.email}</p>
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-[#073B30]">{u.role}</td>
                      <td className="px-5 py-3.5 text-[#1C3029]">{u.teamUnit}</td>
                      <td className="px-5 py-3.5">
                        <StatusText status={u.isActive ? 'Active' : 'Inactive'} />
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUser(u);
                            setEditName(u.fullName);
                            setEditPhone(u.phone);
                            setEditUnit(u.teamUnit);
                            setEditRole(u.role);
                          }}
                          className="px-3 py-1.5 rounded-xl border border-[#78865A]/35 font-semibold text-[#1C3029] hover:bg-[#F5F3E9] cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResetAccess(u)}
                          className="px-3 py-1.5 rounded-xl border border-[#78865A]/35 font-semibold text-[#1C3029] hover:bg-[#F5F3E9] cursor-pointer"
                        >
                          Reset Access
                        </button>
                        {u.id !== user.id && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmToggleUser(u)}
                            className={`px-3 py-1.5 rounded-xl border font-semibold cursor-pointer ${
                              u.isActive
                                ? 'border-red-200 text-red-700 hover:bg-red-50'
                                : 'border-[#073B30]/35 text-[#073B30] hover:bg-[#DDF2E8]/45'
                            }`}
                          >
                            {u.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* HOD MANAGEMENT */}
      {activeTab === 'hod-management' && (
        <div className="space-y-6">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-4 shadow-xs">
            <h2 className="text-base font-bold text-[#1C3029]">Appoint or Transfer Media Team HOD</h2>
            <p className="text-xs text-[#718177]">
              Select an active Media Team member to appoint as Head of Department.
            </p>
            <form onSubmit={handleAppointHod} className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div>
                <label htmlFor="hod-select" className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Select Member
                </label>
                <select
                  id="hod-select"
                  required
                  value={appointUserId}
                  onChange={(e) => setAppointUserId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Choose team member</option>
                  {workspace.users
                    .filter((u) => u.isActive && u.role !== 'SUPER_ADMIN')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.role})
                      </option>
                    ))}
                </select>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#1C3029] pb-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={demotePrevHod}
                  onChange={(e) => setDemotePrevHod(e.target.checked)}
                  className="accent-[#073B30]"
                />
                <span>Transition previous HOD to Member</span>
              </label>
              <motion.button
                type="submit"
                disabled={busy || !appointUserId}
                whileTap={{ scale: 0.98 }}
                transition={SF_MOTION.buttonTap}
                className="px-4 py-2.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold disabled:opacity-40 transition-colors cursor-pointer"
              >
                Confirm HOD Appointment
              </motion.button>
            </form>
          </div>

          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-3 shadow-xs">
            <h3 className="text-sm font-bold text-[#1C3029]">Active Heads of Department</h3>
            {currentHods.length === 0 ? (
              <p className="text-xs text-[#718177]">No HOD is currently appointed.</p>
            ) : (
              currentHods.map((h) => (
                <div
                  key={h.id}
                  className="p-4 rounded-xl bg-[#F5F3E9]/70 border border-[#78865A]/15 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-bold text-[#1C3029]">{h.fullName}</p>
                    <p className="text-[#718177]">
                      {h.email} · {h.teamUnit}
                    </p>
                  </div>
                  <span className="font-semibold text-[#073B30]">Appointed HOD</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MEDIA TEAM OVERVIEW */}
      {activeTab === 'media-team' && (
        <div className="space-y-6">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 shadow-xs">
            <h2 className="text-base font-bold text-[#1C3029]">{workspace.department.name}</h2>
            <p className="text-xs text-[#718177] mt-1">{workspace.department.description}</p>
          </div>

          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-[#78865A]/15">
              <h3 className="text-sm font-bold text-[#1C3029]">Team Directory & Task Progress</h3>
            </div>
            {workspace.users.filter((u) => u.role !== 'SUPER_ADMIN').length === 0 ? (
              <div className="p-8 text-center text-xs text-[#718177]">
                No Media Team members added yet. Provision accounts in User Management.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F3E9]/80 text-[#718177] font-semibold">
                    <tr>
                      <th className="px-5 py-3">Member</th>
                      <th className="px-5 py-3">Role</th>
                      <th className="px-5 py-3">Unit</th>
                      <th className="px-5 py-3 text-right">Assigned</th>
                      <th className="px-5 py-3 text-right">Approved</th>
                      <th className="px-5 py-3 text-right">Overdue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#78865A]/15">
                    {workspace.users
                      .filter((u) => u.role !== 'SUPER_ADMIN')
                      .map((m) => {
                        const mTasks = workspace.tasks.filter((t) => t.assignedToId === m.id);
                        const mStats = calculateTaskStats(mTasks);
                        return (
                          <tr key={m.id} className="hover:bg-[#F5F3E9]/45 transition-colors">
                            <td className="px-5 py-3.5 font-semibold text-[#1C3029]">{m.fullName}</td>
                            <td className="px-5 py-3.5 text-[#073B30] font-semibold">{m.role}</td>
                            <td className="px-5 py-3.5 text-[#718177]">{m.teamUnit}</td>
                            <td className="px-5 py-3.5 text-right font-mono-tabular">{mStats.total}</td>
                            <td className="px-5 py-3.5 text-right font-mono-tabular text-[#073B30] font-semibold">
                              {mStats.approved}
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
            )}
          </div>
        </div>
      )}

      {/* TASK OVERVIEW */}
      {activeTab === 'task-overview' && (
        <div className="space-y-5">
          <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <input
              type="search"
              value={taskSearch}
              onChange={(e) => setTaskSearch(e.target.value)}
              placeholder="Search tasks or assignees..."
              className="px-3.5 py-2 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-xs text-[#1C3029] sm:w-72 focus:outline-none focus:border-[#073B30]"
            />
            <select
              aria-label="Filter tasks by status"
              value={taskStatusFilter}
              onChange={(e) => setTaskStatusFilter(e.target.value)}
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

          {filteredTasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="You don't have any assigned tasks yet."
              description="Department tasks created by the HOD will appear here for oversight."
            />
          ) : (
            <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F3E9]/80 text-[#718177] font-semibold">
                    <tr>
                      <th className="px-5 py-3">Task</th>
                      <th className="px-5 py-3">Assignee</th>
                      <th className="px-5 py-3">Priority</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#78865A]/15">
                    {filteredTasks.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedTask(t)}
                        className="hover:bg-[#F5F3E9]/55 cursor-pointer transition-colors"
                      >
                        <td className="px-5 py-3.5 font-semibold text-[#1C3029]">{t.title}</td>
                        <td className="px-5 py-3.5 text-[#718177]">{t.assignedToName || 'Unassigned'}</td>
                        <td className="px-5 py-3.5 text-[#1C3029]">{t.priority}</td>
                        <td className="px-5 py-3.5">
                          <StatusText status={getEffectiveTaskStatus(t)} />
                        </td>
                        <td className="px-5 py-3.5 font-mono-tabular text-[#1C3029]">
                          {t.deadline.slice(0, 10)}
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

      {/* REPORTS */}
      {activeTab === 'reports' && (
        <ReportsView
          organizationName={workspace.organization.name}
          departmentName={workspace.department.name}
          tasks={workspace.tasks}
          users={workspace.users}
        />
      )}

      {/* AUDIT LOGS */}
      {activeTab === 'audit-logs' && (
        <div className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-[#78865A]/15 flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#78865A]" />
            <h2 className="text-sm font-bold text-[#1C3029]">System Audit Logs</h2>
          </div>
          {workspace.auditLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#718177]">
              System events and administrative actions will appear here.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F3E9]/80 text-[#718177] font-semibold">
                  <tr>
                    <th className="px-5 py-3">Timestamp</th>
                    <th className="px-5 py-3">Actor</th>
                    <th className="px-5 py-3">Event</th>
                    <th className="px-5 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#78865A]/15">
                  {workspace.auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#F5F3E9]/45 transition-colors">
                      <td className="px-5 py-3 font-mono-tabular text-[#718177] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 font-semibold text-[#1C3029]">{log.actorName || 'System'}</td>
                      <td className="px-5 py-3 font-mono-tabular text-[#073B30]">{log.action}</td>
                      <td className="px-5 py-3 text-[#1C3029]">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* NOTIFICATIONS */}
      {activeTab === 'notifications' && (
        <NotificationsView
          notifications={workspace.notifications}
          onRefresh={onRefresh}
          onNavigateTab={(tab) => onSelectTab(tab === 'my-tasks' ? 'task-overview' : 'overview')}
        />
      )}

      {/* SETTINGS */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveSettings}
            className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-6 space-y-5 shadow-xs"
          >
            <h2 className="text-base font-bold text-[#1C3029]">Church & Department Configuration</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#1C3029] mb-1">
                  Church / Organisation Name
                </label>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1C3029] mb-1">Contact Email</label>
                <input
                  type="email"
                  value={orgEmail}
                  onChange={(e) => setOrgEmail(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1C3029] mb-1">Contact Phone</label>
                <input
                  type="tel"
                  value={orgPhone}
                  onChange={(e) => setOrgPhone(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1C3029] mb-1">Address</label>
                <input
                  type="text"
                  value={orgAddress}
                  onChange={(e) => setOrgAddress(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1C3029] mb-1">Weekly Review Day</label>
                <input
                  type="text"
                  value={fridayDay}
                  onChange={(e) => setFridayDay(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1C3029] mb-1">Sunday Service Time</label>
                <input
                  type="time"
                  value={sundayTime}
                  onChange={(e) => setSundayTime(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-3 border-t border-[#78865A]/15 text-xs text-[#1C3029]">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireApproval}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  className="accent-[#073B30]"
                />
                <span>Require HOD verification before tasks are marked Approved</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowUploads}
                  onChange={(e) => setAllowUploads(e.target.checked)}
                  className="accent-[#073B30]"
                />
                <span>Allow Media Team members to attach deliverable files on submissions</span>
              </label>
            </div>

            <motion.button
              type="submit"
              disabled={busy}
              whileTap={{ scale: 0.98 }}
              transition={SF_MOTION.buttonTap}
              className="px-4 py-2.5 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer"
            >
              Save Settings
            </motion.button>
          </form>
        </div>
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

      <ConfirmDialog
        open={Boolean(confirmToggleUser)}
        title={
          confirmToggleUser?.isActive
            ? `Deactivate ${confirmToggleUser.fullName}?`
            : `Reactivate ${confirmToggleUser?.fullName}?`
        }
        message={
          confirmToggleUser?.isActive
            ? 'This member will no longer be able to sign in until reactivated by a Super Admin.'
            : 'This member will regain access to the Media Team workspace.'
        }
        confirmLabel={confirmToggleUser?.isActive ? 'Deactivate Account' : 'Reactivate Account'}
        variant={confirmToggleUser?.isActive ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={handleConfirmToggleActive}
        onCancel={() => setConfirmToggleUser(null)}
      />
    </ShellLayout>
  );
}
