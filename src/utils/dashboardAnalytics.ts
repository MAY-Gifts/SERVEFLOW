import { calculateTaskStats, getEffectiveTaskStatus } from './serveflowLogic';
import type {
  AuditLog,
  DepartmentTask,
  Meeting,
  SundayProgramme,
  UserProfile,
} from '../types';

export interface StatusBreakdownItem {
  label: string;
  count: number;
  percentage: number;
  color: string;
  trackColor: string;
}

export interface MemberWorkloadSummary {
  memberId: string;
  fullName: string;
  teamUnit: string;
  role: string;
  totalAssigned: number;
  approved: number;
  active: number;
  submittedForReview: number;
  overdue: number;
  completionRate: number | null;
}

export interface ActivityFeedItem {
  id: string;
  title: string;
  subtitle: string;
  timestamp: string;
  category: 'task' | 'audit' | 'meeting';
}

export interface UpcomingScheduleItem {
  id: string;
  kind: 'meeting' | 'sunday' | 'deadline';
  title: string;
  date: string;
  meta: string;
  statusLabel: string;
}

export function buildStatusBreakdown(
  tasks: DepartmentTask[],
  now: Date = new Date()
): StatusBreakdownItem[] {
  if (tasks.length === 0) return [];
  const stats = calculateTaskStats(tasks, now);
  const activeTotal = Math.max(tasks.length - stats.cancelled, 0);
  if (activeTotal === 0) return [];

  const items: Array<Omit<StatusBreakdownItem, 'percentage'>> = [
    {
      label: 'Approved',
      count: stats.approved,
      color: '#073B30',
      trackColor: '#DDF2E8',
    },
    {
      label: 'Submitted for Review',
      count: stats.submittedForReview,
      color: '#174D3C',
      trackColor: '#DDF2E8',
    },
    {
      label: 'In Progress',
      count: stats.inProgress,
      color: '#78865A',
      trackColor: '#F5F3E9',
    },
    {
      label: 'Pending',
      count: stats.pending,
      color: '#718177',
      trackColor: '#F5F3E9',
    },
    {
      label: 'Revision Required',
      count: stats.revisionRequired,
      color: '#B45309',
      trackColor: '#FEF3C7',
    },
    {
      label: 'Overdue',
      count: stats.overdue,
      color: '#B91C1C',
      trackColor: '#FEE2E2',
    },
  ];

  return items.map((item) => ({
    ...item,
    percentage: Math.round((item.count / activeTotal) * 100),
  }));
}

export function buildMemberWorkloads(
  users: UserProfile[],
  tasks: DepartmentTask[],
  now: Date = new Date()
): MemberWorkloadSummary[] {
  return users
    .filter((u) => u.isActive && u.role !== 'SUPER_ADMIN')
    .map((m) => {
      const mTasks = tasks.filter((t) => t.assignedToId === m.id);
      const stats = calculateTaskStats(mTasks, now);
      return {
        memberId: m.id,
        fullName: m.fullName,
        teamUnit: m.teamUnit,
        role: m.role,
        totalAssigned: stats.total,
        approved: stats.approved,
        active: stats.pending + stats.inProgress + stats.revisionRequired,
        submittedForReview: stats.submittedForReview,
        overdue: stats.overdue,
        completionRate: stats.completionRate,
      };
    })
    .sort((a, b) => b.totalAssigned - a.totalAssigned || a.fullName.localeCompare(b.fullName));
}

export function getUpcomingDeadlines(
  tasks: DepartmentTask[],
  limit = 5,
  now: Date = new Date()
): DepartmentTask[] {
  return tasks
    .filter((t) => {
      const eff = getEffectiveTaskStatus(t, now);
      return eff !== 'Approved' && eff !== 'Cancelled';
    })
    .sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime())
    .slice(0, limit);
}

export function buildRecentActivityFeed(
  tasks: DepartmentTask[],
  auditLogs: AuditLog[],
  meetings: Meeting[],
  limit = 6
): ActivityFeedItem[] {
  const items: ActivityFeedItem[] = [];

  for (const task of tasks) {
    for (const log of task.activityLogs) {
      items.push({
        id: `task-log-${log.id}`,
        title: `${log.actorName || 'Team Member'} · ${task.title}`,
        subtitle: log.details || log.action,
        timestamp: log.createdAt,
        category: 'task',
      });
    }
  }

  for (const audit of auditLogs) {
    items.push({
      id: `audit-${audit.id}`,
      title: `${audit.actorName || 'System'} · ${audit.action}`,
      subtitle: audit.details,
      timestamp: audit.createdAt,
      category: 'audit',
    });
  }

  for (const meeting of meetings) {
    items.push({
      id: `meeting-${meeting.id}`,
      title: meeting.title,
      subtitle: `${meeting.meetingDate} at ${meeting.meetingTime} · ${meeting.venue}`,
      timestamp: meeting.updatedAt || meeting.createdAt,
      category: 'meeting',
    });
  }

  return items
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);
}

export function buildUpcomingSchedule(
  meetings: Meeting[],
  programmes: SundayProgramme[],
  limit = 5
): UpcomingScheduleItem[] {
  const schedule: UpcomingScheduleItem[] = [];

  for (const m of meetings) {
    if (m.status === 'Cancelled') continue;
    schedule.push({
      id: `sch-m-${m.id}`,
      kind: 'meeting',
      title: m.title,
      date: m.meetingDate,
      meta: `${m.meetingTime} · ${m.venue}`,
      statusLabel: m.status,
    });
  }

  for (const p of programmes) {
    const readiness =
      p.readinessPercentage === null ? 'No checklist items' : `${p.readinessPercentage}% ready`;
    schedule.push({
      id: `sch-s-${p.id}`,
      kind: 'sunday',
      title: p.serviceTitle,
      date: p.serviceDate,
      meta: `${p.responsibilities.length} responsibilities`,
      statusLabel: readiness,
    });
  }

  return schedule
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(0, limit);
}
