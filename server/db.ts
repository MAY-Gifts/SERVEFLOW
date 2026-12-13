import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'serveflow.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      tagline TEXT NOT NULL DEFAULT 'Plan. Serve. Deliver.',
      logo_url TEXT,
      address TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL,
      UNIQUE (organization_id, slug)
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'HOD', 'MEMBER')),
      team_unit TEXT NOT NULL DEFAULT 'General Media',
      is_active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      avatar_initials TEXT NOT NULL,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_team_members (
      id TEXT PRIMARY KEY,
      profile_id TEXT UNIQUE NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      is_hod INTEGER NOT NULL DEFAULT 0,
      unit_specialty TEXT NOT NULL DEFAULT 'General Media',
      joined_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active'
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      remember_me INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invite_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS department_tasks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low', 'Normal', 'High', 'Critical')),
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (
        status IN ('Pending', 'In Progress', 'Submitted for Review', 'Revision Required', 'Approved', 'Overdue', 'Cancelled')
      ),
      start_date TEXT NOT NULL,
      deadline TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      is_recurring INTEGER NOT NULL DEFAULT 0,
      recurrence_pattern TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_assignments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES department_tasks(id) ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      assigned_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      assigned_at TEXT NOT NULL,
      UNIQUE (task_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS task_submissions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES department_tasks(id) ON DELETE CASCADE,
      submitted_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      summary_note TEXT NOT NULL,
      deliverable_url TEXT,
      attachment_name TEXT,
      attachment_path TEXT,
      review_status TEXT NOT NULL DEFAULT 'Pending Review' CHECK (review_status IN ('Pending Review', 'Approved', 'Revision Required')),
      reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      review_feedback TEXT,
      submitted_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS task_comments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES department_tasks(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      comment_type TEXT NOT NULL DEFAULT 'comment' CHECK (comment_type IN ('comment', 'challenge', 'system')),
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_attachments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES department_tasks(id) ON DELETE CASCADE,
      uploaded_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_activity_logs (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES department_tasks(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT,
      details TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'task',
      link_tab TEXT NOT NULL DEFAULT 'dashboard',
      reference_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weekly_reviews (
      id TEXT PRIMARY KEY,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      week_ending TEXT NOT NULL,
      tasks_assigned INTEGER NOT NULL DEFAULT 0,
      tasks_approved INTEGER NOT NULL DEFAULT 0,
      tasks_pending INTEGER NOT NULL DEFAULT 0,
      tasks_overdue INTEGER NOT NULL DEFAULT 0,
      tasks_revision INTEGER NOT NULL DEFAULT 0,
      challenges_summary TEXT NOT NULL DEFAULT '',
      sunday_focus TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meetings (
      id TEXT PRIMARY KEY,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      meeting_date TEXT NOT NULL,
      meeting_time TEXT NOT NULL,
      venue TEXT NOT NULL,
      agenda TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      decisions TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled', 'Completed', 'Cancelled')),
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meeting_attendees (
      id TEXT PRIMARY KEY,
      meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      attended INTEGER NOT NULL DEFAULT 0,
      UNIQUE (meeting_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS meeting_action_points (
      id TEXT PRIMARY KEY,
      meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      assigned_to TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      due_date TEXT,
      converted_task_id TEXT REFERENCES department_tasks(id) ON DELETE SET NULL,
      is_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sunday_programmes (
      id TEXT PRIMARY KEY,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      service_date TEXT NOT NULL,
      service_title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sunday_responsibilities (
      id TEXT PRIMARY KEY,
      programme_id TEXT NOT NULL REFERENCES sunday_programmes(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General Media',
      assigned_member_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Completed')),
      deadline TEXT,
      linked_task_id TEXT REFERENCES department_tasks(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id TEXT PRIMARY KEY,
      organization_name TEXT NOT NULL,
      department_name TEXT NOT NULL,
      allow_member_file_uploads INTEGER NOT NULL DEFAULT 1,
      require_hod_approval INTEGER NOT NULL DEFAULT 1,
      friday_review_day TEXT NOT NULL DEFAULT 'Friday',
      default_sunday_service_time TEXT NOT NULL DEFAULT '08:00',
      updated_at TEXT NOT NULL
    );
  `);

  // Seed ONLY the base church organization, Media Team department, and app_settings (NO demo users/tasks/data)
  const orgCount = (db.prepare('SELECT COUNT(*) as c FROM organizations').get() as { c: number }).c;
  if (orgCount === 0) {
    const now = new Date().toISOString();
    const orgId = crypto.randomUUID();
    const deptId = crypto.randomUUID();

    db.prepare(`
      INSERT INTO organizations (id, name, slug, tagline, address, contact_email, contact_phone, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?)
    `).run(orgId, 'RCCG True Vine Assembly', 'rccg-true-vine-assembly', 'Plan. Serve. Deliver.', '', '', '', now);

    db.prepare(`
      INSERT INTO departments (id, organization_id, name, slug, description, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'Active', ?)
    `).run(
      deptId,
      orgId,
      'Media Team',
      'media-team',
      'Projection, graphics, livestreaming, camera operations, and audio-visual media production.',
      now
    );

    db.prepare(`
      INSERT INTO app_settings (id, organization_name, department_name, allow_member_file_uploads, require_hod_approval, friday_review_day, default_sunday_service_time, updated_at)
      VALUES ('default', 'RCCG True Vine Assembly', 'Media Team', 1, 1, 'Friday', '08:00', ?)
    `).run(now);
  }
}

initDatabase();
