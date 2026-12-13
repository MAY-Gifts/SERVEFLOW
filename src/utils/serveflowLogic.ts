import type {
  DepartmentTask,
  RoleCode,
  SundayResponsibility,
  TaskStatus,
  UserProfile,
} from '../types';

export function computeInitials(fullName: string): string {
  const cleaned = fullName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'SF';
  const parts = cleaned.split(' ');
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function validatePasswordStrength(password: string): { valid: boolean; error: string | null } {
  if (!password || password.length < 8) {
    return { valid: false, error: 'Password must be at least 8 characters long.' };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { valid: false, error: 'Password must include both letters and numbers.' };
  }
  return { valid: true, error: null };
}

export function isTaskOverdue(
  task: Pick<DepartmentTask, 'status' | 'deadline'>,
  now: Date = new Date()
): boolean {
  if (task.status === 'Approved' || task.status === 'Cancelled') {
    return false;
  }
  if (task.status === 'Overdue') {
    return true;
  }
  const deadlineTime = new Date(task.deadline).getTime();
  if (Number.isNaN(deadlineTime)) return false;
  return deadlineTime < now.getTime();
}

export function getEffectiveTaskStatus(
  task: Pick<DepartmentTask, 'status' | 'deadline'>,
  now: Date = new Date()
): TaskStatus {
  if (isTaskOverdue(task, now) && task.status !== 'Submitted for Review') {
    return 'Overdue';
  }
  return task.status;
}

export interface TaskDashboardStats {
  total: number;
  pending: number;
  inProgress: number;
  submittedForReview: number;
  revisionRequired: number;
  approved: number;
  overdue: number;
  cancelled: number;
  dueToday: number;
  completionRate: number | null;
}

export function calculateTaskStats(
  tasks: Array<Pick<DepartmentTask, 'status' | 'deadline'>>,
  now: Date = new Date()
): TaskDashboardStats {
  const todayStr = now.toISOString().slice(0, 10);
  let pending = 0;
  let inProgress = 0;
  let submittedForReview = 0;
  let revisionRequired = 0;
  let approved = 0;
  let overdue = 0;
  let cancelled = 0;
  let dueToday = 0;

  for (const task of tasks) {
    const eff = getEffectiveTaskStatus(task, now);
    if (eff === 'Pending') pending++;
    else if (eff === 'In Progress') inProgress++;
    else if (eff === 'Submitted for Review') submittedForReview++;
    else if (eff === 'Revision Required') revisionRequired++;
    else if (eff === 'Approved') approved++;
    else if (eff === 'Overdue') overdue++;
    else if (eff === 'Cancelled') cancelled++;

    const deadlineStr = typeof task.deadline === 'string' ? task.deadline.slice(0, 10) : '';
    if (
      deadlineStr === todayStr &&
      eff !== 'Approved' &&
      eff !== 'Cancelled'
    ) {
      dueToday++;
    }
  }

  const activeTotal = tasks.length - cancelled;
  const completionRate = activeTotal > 0 ? Math.round((approved / activeTotal) * 100) : null;

  return {
    total: tasks.length,
    pending,
    inProgress,
    submittedForReview,
    revisionRequired,
    approved,
    overdue,
    cancelled,
    dueToday,
    completionRate,
  };
}

export function calculateSundayReadiness(
  responsibilities: Array<Pick<SundayResponsibility, 'status'>>
): number | null {
  if (responsibilities.length === 0) return null;
  const completed = responsibilities.filter((r) => r.status === 'Completed').length;
  return Math.round((completed / responsibilities.length) * 100);
}

export function canRoleTransitionTaskStatus(
  role: RoleCode,
  currentStatus: TaskStatus,
  nextStatus: TaskStatus,
  isAssignee: boolean
): { allowed: boolean; reason?: string } {
  if (nextStatus === 'Approved') {
    if (role !== 'HOD' && role !== 'SUPER_ADMIN') {
      return { allowed: false, reason: 'Only an authorised HOD or Super Admin can approve tasks.' };
    }
    if (isAssignee && role !== 'SUPER_ADMIN') {
      return { allowed: false, reason: 'Users cannot approve their own task submissions.' };
    }
    if (currentStatus !== 'Submitted for Review') {
      return { allowed: false, reason: 'Only tasks submitted for review can be approved.' };
    }
    return { allowed: true };
  }

  if (nextStatus === 'Revision Required') {
    if (role !== 'HOD' && role !== 'SUPER_ADMIN') {
      return { allowed: false, reason: 'Only an authorised HOD or Super Admin can request revisions.' };
    }
    return { allowed: true };
  }

  if (nextStatus === 'Cancelled') {
    if (role !== 'HOD' && role !== 'SUPER_ADMIN') {
      return { allowed: false, reason: 'Only an authorised HOD or Super Admin can cancel tasks.' };
    }
    return { allowed: true };
  }

  if (nextStatus === 'In Progress') {
    if (!isAssignee && role === 'MEMBER') {
      return { allowed: false, reason: 'You can only start tasks assigned to you.' };
    }
    if (currentStatus === 'Approved' || currentStatus === 'Cancelled') {
      return { allowed: false, reason: 'Completed or cancelled tasks cannot be restarted.' };
    }
    return { allowed: true };
  }

  if (nextStatus === 'Submitted for Review') {
    if (!isAssignee && role === 'MEMBER') {
      return { allowed: false, reason: 'You can only submit tasks assigned to you.' };
    }
    if (currentStatus === 'Approved' || currentStatus === 'Cancelled') {
      return { allowed: false, reason: 'This task is already closed.' };
    }
    return { allowed: true };
  }

  return { allowed: role === 'HOD' || role === 'SUPER_ADMIN' };
}

export function canUserAssignRole(actorRole: RoleCode, targetRole: RoleCode): boolean {
  if (actorRole === 'SUPER_ADMIN') return true;
  if (actorRole === 'HOD') return targetRole === 'MEMBER';
  return false;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTasksCsv(
  tasks: DepartmentTask[],
  users: UserProfile[],
  now: Date = new Date()
): string {
  const headers = [
    'Task ID',
    'Title',
    'Assigned Member',
    'Priority',
    'Status',
    'Start Date',
    'Deadline',
    'Created At',
  ];
  const rows = tasks.map((t) => {
    const member = users.find((u) => u.id === t.assignedToId);
    return [
      t.id,
      t.title,
      member?.fullName || 'Unassigned',
      t.priority,
      getEffectiveTaskStatus(t, now),
      t.startDate.slice(0, 10),
      t.deadline.slice(0, 10),
      t.createdAt.slice(0, 10),
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

export function getAllowedTabsForRole(role: RoleCode): string[] {
  if (role === 'SUPER_ADMIN') {
    return [
      'overview',
      'user-management',
      'hod-management',
      'media-team',
      'task-overview',
      'reports',
      'audit-logs',
      'notifications',
      'settings',
    ];
  }
  if (role === 'HOD') {
    return [
      'dashboard',
      'tasks',
      'assign-tasks',
      'team-members',
      'review-submissions',
      'weekly-reviews',
      'meetings',
      'sunday-preparation',
      'reports',
      'notifications',
      'profile',
    ];
  }
  return [
    'my-dashboard',
    'my-tasks',
    'upcoming-tasks',
    'submitted-tasks',
    'approved-tasks',
    'notifications',
    'meetings',
    'sunday-preparation',
    'my-profile',
  ];
}

export function getDefaultTabForRole(role: RoleCode): string {
  if (role === 'SUPER_ADMIN') return 'overview';
  if (role === 'HOD') return 'dashboard';
  return 'my-dashboard';
}
