import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemberWorkloads,
  buildRecentActivityFeed,
  buildStatusBreakdown,
  buildUpcomingSchedule,
  getUpcomingDeadlines,
} from './dashboardAnalytics';
import type { DepartmentTask, Meeting, SundayProgramme, UserProfile } from '../types';

function makeTask(overrides: Partial<DepartmentTask>): DepartmentTask {
  return {
    id: 'task-1',
    organizationId: 'org-1',
    departmentId: 'dept-1',
    title: 'Sample Task',
    description: '',
    instructions: '',
    priority: 'Normal',
    status: 'Pending',
    startDate: '2026-04-01T00:00:00.000Z',
    deadline: '2026-04-20T00:00:00.000Z',
    createdBy: 'hod-1',
    assignedToId: 'mem-1',
    isRecurring: false,
    recurrencePattern: null,
    submissions: [],
    comments: [],
    attachments: [],
    activityLogs: [],
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    id: 'mem-1',
    organizationId: 'org-1',
    departmentId: 'dept-1',
    fullName: 'Daniel Okafor',
    email: 'daniel@truevineassembly.org',
    phone: '',
    role: 'MEMBER',
    teamUnit: 'Graphics & Visuals',
    isActive: true,
    mustChangePassword: false,
    avatarInitials: 'DO',
    lastLoginAt: null,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

test('buildStatusBreakdown returns empty array when no active tasks exist', () => {
  assert.deepEqual(buildStatusBreakdown([]), []);
  assert.deepEqual(
    buildStatusBreakdown([makeTask({ status: 'Cancelled' })]),
    []
  );
});

test('buildStatusBreakdown computes real percentages excluding cancelled tasks', () => {
  const now = new Date('2026-04-10T12:00:00.000Z');
  const tasks = [
    makeTask({ id: 't1', status: 'Approved', deadline: '2026-04-15T00:00:00.000Z' }),
    makeTask({ id: 't2', status: 'In Progress', deadline: '2026-04-15T00:00:00.000Z' }),
    makeTask({ id: 't3', status: 'Submitted for Review', deadline: '2026-04-15T00:00:00.000Z' }),
    makeTask({ id: 't4', status: 'Pending', deadline: '2026-04-05T00:00:00.000Z' }), // effective Overdue
    makeTask({ id: 't5', status: 'Cancelled', deadline: '2026-04-05T00:00:00.000Z' }),
  ];

  const breakdown = buildStatusBreakdown(tasks, now);
  const byLabel = Object.fromEntries(breakdown.map((b) => [b.label, b]));

  assert.equal(byLabel['Approved'].count, 1);
  assert.equal(byLabel['Approved'].percentage, 25);
  assert.equal(byLabel['In Progress'].count, 1);
  assert.equal(byLabel['Submitted for Review'].count, 1);
  assert.equal(byLabel['Overdue'].count, 1);
  assert.equal(byLabel['Pending'].count, 0);
});

test('buildMemberWorkloads excludes super admins and inactive users and ranks by assigned tasks', () => {
  const now = new Date('2026-04-10T12:00:00.000Z');
  const users = [
    makeUser({ id: 'sa-1', fullName: 'Admin', role: 'SUPER_ADMIN' }),
    makeUser({ id: 'mem-1', fullName: 'Alice', teamUnit: 'Camera Operations' }),
    makeUser({ id: 'mem-2', fullName: 'Bola', teamUnit: 'Graphics & Visuals' }),
    makeUser({ id: 'mem-3', fullName: 'Inactive', isActive: false }),
  ];
  const tasks = [
    makeTask({ id: '1', assignedToId: 'mem-2', status: 'Approved', deadline: '2026-04-12T00:00:00.000Z' }),
    makeTask({ id: '2', assignedToId: 'mem-2', status: 'In Progress', deadline: '2026-04-12T00:00:00.000Z' }),
    makeTask({ id: '3', assignedToId: 'mem-1', status: 'Pending', deadline: '2026-04-12T00:00:00.000Z' }),
  ];

  const workloads = buildMemberWorkloads(users, tasks, now);
  assert.equal(workloads.length, 2);
  assert.equal(workloads[0].fullName, 'Bola');
  assert.equal(workloads[0].totalAssigned, 2);
  assert.equal(workloads[0].completionRate, 50);
  assert.equal(workloads[1].fullName, 'Alice');
  assert.equal(workloads[1].totalAssigned, 1);
});

test('getUpcomingDeadlines sorts chronologically and omits approved/cancelled tasks', () => {
  const now = new Date('2026-04-10T00:00:00.000Z');
  const tasks = [
    makeTask({ id: 'late', status: 'Pending', deadline: '2026-04-18T00:00:00.000Z' }),
    makeTask({ id: 'done', status: 'Approved', deadline: '2026-04-11T00:00:00.000Z' }),
    makeTask({ id: 'soon', status: 'In Progress', deadline: '2026-04-12T00:00:00.000Z' }),
  ];

  const upcoming = getUpcomingDeadlines(tasks, 5, now);
  assert.deepEqual(
    upcoming.map((t) => t.id),
    ['soon', 'late']
  );
});

test('buildRecentActivityFeed and buildUpcomingSchedule merge real events chronologically', () => {
  const tasks = [
    makeTask({
      id: 't1',
      title: 'Slides',
      activityLogs: [
        {
          id: 'log-1',
          taskId: 't1',
          actorId: 'mem-1',
          actorName: 'Bola',
          action: 'SUBMITTED',
          previousStatus: 'In Progress',
          newStatus: 'Submitted for Review',
          details: 'Uploaded slide deck',
          createdAt: '2026-04-10T10:00:00.000Z',
        },
      ],
    }),
  ];
  const meetings: Meeting[] = [
    {
      id: 'm1',
      departmentId: 'dept-1',
      title: 'Friday Media Sync',
      meetingDate: '2026-04-12',
      meetingTime: '18:00',
      venue: 'Control Room',
      agenda: '',
      notes: '',
      decisions: '',
      status: 'Scheduled',
      createdBy: 'hod-1',
      attendees: [],
      actionPoints: [],
      createdAt: '2026-04-09T09:00:00.000Z',
      updatedAt: '2026-04-09T09:00:00.000Z',
    },
  ];
  const programmes: SundayProgramme[] = [
    {
      id: 'sp1',
      departmentId: 'dept-1',
      serviceDate: '2026-04-14',
      serviceTitle: 'Sunday Worship Service',
      notes: '',
      createdBy: 'hod-1',
      responsibilities: [],
      readinessPercentage: null,
      createdAt: '2026-04-08T09:00:00.000Z',
    },
  ];

  const feed = buildRecentActivityFeed(tasks, [], meetings, 5);
  assert.equal(feed.length, 2);
  assert.equal(feed[0].category, 'task');

  const schedule = buildUpcomingSchedule(meetings, programmes, 5);
  assert.equal(schedule.length, 2);
  assert.equal(schedule[0].kind, 'meeting');
  assert.equal(schedule[1].kind, 'sunday');
});
