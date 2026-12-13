import { jsPDF } from 'jspdf';
import type { DepartmentTask, UserProfile } from '../types';
import { buildTasksCsv, calculateTaskStats, getEffectiveTaskStatus } from './serveflowLogic';

export function downloadTasksCsv(
  tasks: DepartmentTask[],
  users: UserProfile[],
  periodLabel: string
) {
  const csv = buildTasksCsv(tasks, users);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safePeriod = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  link.href = url;
  link.download = `serveflow-media-team-${safePeriod}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadMediaTeamPdfReport(params: {
  organizationName: string;
  departmentName: string;
  periodLabel: string;
  tasks: DepartmentTask[];
  users: UserProfile[];
}) {
  const { organizationName, departmentName, periodLabel, tasks, users } = params;
  const stats = calculateTaskStats(tasks);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  // Header band
  doc.setFillColor(7, 59, 48); // #073B30 Forest Green
  doc.rect(0, 0, 595, 92, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text('ServeFlow', 40, 38);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`${organizationName} — ${departmentName}`, 40, 56);
  doc.text(`Reporting Period: ${periodLabel}   |   Generated: ${new Date().toLocaleDateString()}`, 40, 72);

  // Summary Metrics
  doc.setTextColor(28, 48, 41); // #1C3029 Primary Text
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('Departmental Summary', 40, 128);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  const summaryLines = [
    `Total Tasks: ${stats.total}`,
    `Approved Tasks: ${stats.approved}`,
    `Pending / In Progress: ${stats.pending + stats.inProgress}`,
    `Submitted for Review: ${stats.submittedForReview}`,
    `Revision Required: ${stats.revisionRequired}`,
    `Overdue Tasks: ${stats.overdue}`,
    `Completion Rate: ${stats.completionRate === null ? 'No active tasks recorded' : `${stats.completionRate}%`}`,
  ];

  let y = 148;
  summaryLines.forEach((line) => {
    doc.text(line, 40, y);
    y += 16;
  });

  // Tasks Table
  y += 16;
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('Task Activity Log', 40, y);
  y += 18;

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Title', 40, y);
  doc.text('Assignee', 250, y);
  doc.text('Priority', 370, y);
  doc.text('Status', 430, y);
  doc.text('Deadline', 515, y);
  y += 6;
  doc.setDrawColor(120, 134, 90); // #78865A Olive Green
  doc.line(40, y, 555, y);
  y += 14;

  doc.setFont('helvetica', 'normal');
  const userMap = new Map(users.map((u) => [u.id, u.fullName]));

  for (const t of tasks) {
    if (y > 770) {
      doc.addPage();
      y = 50;
    }
    const title = t.title.length > 36 ? `${t.title.slice(0, 33)}...` : t.title;
    const assignee = (t.assignedToId ? userMap.get(t.assignedToId) : null) || 'Unassigned';
    const effStatus = getEffectiveTaskStatus(t);
    doc.text(title, 40, y);
    doc.text(assignee.slice(0, 20), 250, y);
    doc.text(t.priority, 370, y);
    doc.text(effStatus, 430, y);
    doc.text(t.deadline.slice(0, 10), 515, y);
    y += 16;
  }

  const safePeriod = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`serveflow-report-${safePeriod}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
