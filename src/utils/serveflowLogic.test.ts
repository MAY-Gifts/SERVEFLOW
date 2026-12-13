import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTasksCsv,
  calculateSundayReadiness,
  calculateTaskStats,
  canRoleTransitionTaskStatus,
  canUserAssignRole,
  computeInitials,
  getDefaultTabForRole,
  getEffectiveTaskStatus,
  validatePasswordStrength,
} from './serveflowLogic';
import type { DepartmentTask, UserProfile } from '../types';

test('computeInitials handles single and multi-word names', () => {
  assert.equal(computeInitials('David Okoro'), 'DO');
  assert.equal(computeInitials('Brother Emmanuel Cole'), 'BC');
  assert.equal(computeInitials('Blessing'), 'BL');
  assert.equal(computeInitials('   '), 'SF');
});

test('validatePasswordStrength enforces minimum length and alphanumeric mix', () => {
  assert.equal(validatePasswordStrength('short1').valid, false);
  assert.equal(validatePasswordStrength('onlyletters').valid, false);
  assert.equal(validatePasswordStrength('12345678').valid, false);
  assert.equal(validatePasswordStrength('MediaTeam2026').valid, true);
});

test('calculateTaskStats computes real counts and null completionRate when empty', () => {
  const emptyStats = calculateTaskStats([]);
  assert.equal(emptyStats.total, 0);
  assert.equal(emptyStats.completionRate, null);
  assert.equal(emptyStats.overdue, 0);

  const now = new Date('2026-12-13T12:00:00.000Z');
  const stats = calculateTaskStats(
    [
      { status: 'Approved', deadline: '2026-12-12T12:00:00.000Z' },
      { status: 'Pending', deadline: '2026-12-10T12:00:00.000Z' }, // overdue
      { status: 'In Progress', deadline: '2026-12-13T18:00:00.000Z' }, // due today
      { status: 'Submitted for Review', deadline: '2026-12-11T12:00:00.000Z' }, // submitted stays in review
      { status: 'Cancelled', deadline: '2026-12-11T12:00:00.000Z' },
    ],
    now
  );

  assert.equal(stats.total, 5);
  assert.equal(stats.approved, 1);
  assert.equal(stats.overdue, 1);
  assert.equal(stats.inProgress, 1);
  assert.equal(stats.submittedForReview, 1);
  assert.equal(stats.cancelled, 1);
  assert.equal(stats.dueToday, 1);
  assert.equal(stats.completionRate, 25); // 1 approved out of 4 active
});

test('getEffectiveTaskStatus never marks approved or cancelled tasks overdue', () => {
  const now = new Date('2026-12-13T12:00:00.000Z');
  assert.equal(
    getEffectiveTaskStatus({ status: 'Approved', deadline: '2026-12-01T00:00:00.000Z' }, now),
    'Approved'
  );
  assert.equal(
    getEffectiveTaskStatus({ status: 'Pending', deadline: '2026-12-01T00:00:00.000Z' }, now),
    'Overdue'
  );
});

test('calculateSundayReadiness returns null when no responsibilities exist and real % otherwise', () => {
  assert.equal(calculateSundayReadiness([]), null);
  assert.equal(
    calculateSundayReadiness([
      { status: 'Completed' },
      { status: 'In Progress' },
      { status: 'Completed' },
      { status: 'Pending' },
    ]),
    50
  );
});

test('RBAC status transitions prevent members from approving own tasks', () => {
  const memberApprove = canRoleTransitionTaskStatus('MEMBER', 'Submitted for Review', 'Approved', true);
  assert.equal(memberApprove.allowed, false);

  const hodSelfApprove = canRoleTransitionTaskStatus('HOD', 'Submitted for Review', 'Approved', true);
  assert.equal(hodSelfApprove.allowed, false);

  const hodReviewApprove = canRoleTransitionTaskStatus('HOD', 'Submitted for Review', 'Approved', false);
  assert.equal(hodReviewApprove.allowed, true);

  const memberSubmit = canRoleTransitionTaskStatus('MEMBER', 'In Progress', 'Submitted for Review', true);
  assert.equal(memberSubmit.allowed, true);
});

test('HOD cannot assign SUPER_ADMIN privileges', () => {
  assert.equal(canUserAssignRole('HOD', 'SUPER_ADMIN'), false);
  assert.equal(canUserAssignRole('HOD', 'HOD'), false);
  assert.equal(canUserAssignRole('HOD', 'MEMBER'), true);
  assert.equal(canUserAssignRole('SUPER_ADMIN', 'HOD'), true);
});

test('buildTasksCsv escapes commas and quotes properly', () => {
  const users: UserProfile[] = [
    {
      id: 'u1',
      organizationId: 'o1',
      departmentId: 'd1',
      fullName: 'Ada, Media',
      email: 'ada@truevine.org',
      phone: '',
      role: 'MEMBER',
      teamUnit: 'Graphics',
      isActive: true,
      mustChangePassword: false,
      avatarInitials: 'AM',
      lastLoginAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const tasks: DepartmentTask[] = [
    {
      id: 't1',
      organizationId: 'o1',
      departmentId: 'd1',
      title: 'Prepare "Thanksgiving" Slides',
      description: '',
      instructions: '',
      priority: 'High',
      status: 'Pending',
      startDate: '2026-12-10T00:00:00Z',
      deadline: '2026-12-20T00:00:00Z',
      createdBy: 'u2',
      assignedToId: 'u1',
      isRecurring: false,
      recurrencePattern: null,
      submissions: [],
      comments: [],
      attachments: [],
      activityLogs: [],
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    },
  ];

  const csv = buildTasksCsv(tasks, users, new Date('2026-12-13T00:00:00Z'));
  assert.match(csv, /"Prepare ""Thanksgiving"" Slides"/);
  assert.match(csv, /"Ada, Media"/);
});

test('getDefaultTabForRole routes each role to its dedicated workspace', () => {
  assert.equal(getDefaultTabForRole('SUPER_ADMIN'), 'overview');
  assert.equal(getDefaultTabForRole('HOD'), 'dashboard');
  assert.equal(getDefaultTabForRole('MEMBER'), 'my-dashboard');
});
