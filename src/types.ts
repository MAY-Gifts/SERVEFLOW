export type RoleCode = 'SUPER_ADMIN' | 'HOD' | 'MEMBER';

export type TaskPriority = 'Low' | 'Normal' | 'High' | 'Critical';

export type TaskStatus =
  | 'Pending'
  | 'In Progress'
  | 'Submitted for Review'
  | 'Revision Required'
  | 'Approved'
  | 'Overdue'
  | 'Cancelled';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  logoUrl: string | null;
  address: string;
  contactEmail: string;
  contactPhone: string;
  status: 'Active' | 'Inactive';
  createdAt: string;
}

export interface Department {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string;
  status: 'Active' | 'Inactive';
  createdAt: string;
}

export interface UserProfile {
  id: string;
  organizationId: string;
  departmentId: string | null;
  fullName: string;
  email: string;
  phone: string;
  role: RoleCode;
  teamUnit: string;
  isActive: boolean;
  mustChangePassword: boolean;
  avatarInitials: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskSubmission {
  id: string;
  taskId: string;
  submittedBy: string;
  submittedByName?: string;
  summaryNote: string;
  deliverableUrl: string | null;
  attachmentName: string | null;
  attachmentPath: string | null;
  reviewStatus: 'Pending Review' | 'Approved' | 'Revision Required';
  reviewedBy: string | null;
  reviewedByName?: string | null;
  reviewFeedback: string | null;
  submittedAt: string;
  reviewedAt: string | null;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorId: string;
  authorName?: string;
  authorRole?: RoleCode;
  commentType: 'comment' | 'challenge' | 'system';
  content: string;
  createdAt: string;
}

export interface TaskAttachment {
  id: string;
  taskId: string;
  uploadedBy: string;
  fileName: string;
  filePath: string;
  fileSize: number;
  mimeType: string | null;
  createdAt: string;
}

export interface TaskActivityLog {
  id: string;
  taskId: string;
  actorId: string;
  actorName?: string;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  details: string | null;
  createdAt: string;
}

export interface DepartmentTask {
  id: string;
  organizationId: string;
  departmentId: string;
  title: string;
  description: string;
  instructions: string;
  priority: TaskPriority;
  status: TaskStatus;
  effectiveStatus?: TaskStatus;
  startDate: string;
  deadline: string;
  createdBy: string;
  createdByName?: string;
  assignedToId: string | null;
  assignedToName?: string | null;
  isRecurring: boolean;
  recurrencePattern: string | null;
  submissions: TaskSubmission[];
  comments: TaskComment[];
  attachments: TaskAttachment[];
  activityLogs: TaskActivityLog[];
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: string;
  linkTab: string;
  referenceId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface WeeklyReview {
  id: string;
  departmentId: string;
  weekEnding: string;
  tasksAssigned: number;
  tasksApproved: number;
  tasksPending: number;
  tasksOverdue: number;
  tasksRevision: number;
  challengesSummary: string;
  sundayFocus: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
}

export interface MeetingAttendee {
  id: string;
  meetingId: string;
  memberId: string;
  memberName?: string;
  attended: boolean;
}

export interface MeetingActionPoint {
  id: string;
  meetingId: string;
  description: string;
  assignedTo: string | null;
  assignedToName?: string | null;
  dueDate: string | null;
  convertedTaskId: string | null;
  isCompleted: boolean;
  createdAt: string;
}

export interface Meeting {
  id: string;
  departmentId: string;
  title: string;
  meetingDate: string;
  meetingTime: string;
  venue: string;
  agenda: string;
  notes: string;
  decisions: string;
  status: 'Scheduled' | 'Completed' | 'Cancelled';
  createdBy: string;
  attendees: MeetingAttendee[];
  actionPoints: MeetingActionPoint[];
  createdAt: string;
  updatedAt: string;
}

export interface SundayResponsibility {
  id: string;
  programmeId: string;
  title: string;
  category: string;
  assignedMemberId: string | null;
  assignedMemberName?: string | null;
  status: 'Pending' | 'In Progress' | 'Completed';
  deadline: string | null;
  linkedTaskId: string | null;
  createdAt: string;
}

export interface SundayProgramme {
  id: string;
  departmentId: string;
  serviceDate: string;
  serviceTitle: string;
  notes: string;
  createdBy: string;
  responsibilities: SundayResponsibility[];
  readinessPercentage: number | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorName?: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  details: string;
  createdAt: string;
}

export interface AppSettings {
  organizationName: string;
  departmentName: string;
  allowMemberFileUploads: boolean;
  requireHodApproval: boolean;
  fridayReviewDay: string;
  defaultSundayServiceTime: string;
  supabaseConfigured: boolean;
  authMode: 'supabase' | 'local';
}

export interface WorkspacePayload {
  organization: Organization;
  department: Department;
  users: UserProfile[];
  tasks: DepartmentTask[];
  notifications: NotificationItem[];
  weeklyReviews: WeeklyReview[];
  meetings: Meeting[];
  sundayProgrammes: SundayProgramme[];
  auditLogs: AuditLog[];
  settings: AppSettings;
}
