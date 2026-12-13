import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  MessageSquare,
  Paperclip,
  Play,
  Send,
  X,
} from 'lucide-react';
import { apiRequest, readFileAsBase64 } from '../utils/apiClient';
import type { DepartmentTask, RoleCode, UserProfile } from '../types';

interface TaskDetailDrawerProps {
  task: DepartmentTask;
  currentUser: UserProfile;
  users: UserProfile[];
  allowFileUploads: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function StatusText({ status }: { status: string }) {
  let colorClass = 'text-[#292D25]';
  if (status === 'Approved') colorClass = 'text-[#354629] font-semibold';
  else if (status === 'Submitted for Review') colorClass = 'text-[#657442] font-semibold';
  else if (status === 'Revision Required') colorClass = 'text-amber-700 font-semibold';
  else if (status === 'Overdue') colorClass = 'text-red-700 font-semibold';
  else if (status === 'In Progress') colorClass = 'text-[#657442] font-semibold';
  else if (status === 'Cancelled') colorClass = 'text-[#292D25]/50 line-through';

  return <span className={`text-xs ${colorClass}`}>{status}</span>;
}

export function TaskDetailDrawer({
  task,
  currentUser,
  users,
  allowFileUploads,
  onClose,
  onRefresh,
  onNotify,
}: TaskDetailDrawerProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Submission state
  const [showSubmitForm, setShowSubmitForm] = useState(false);
  const [summaryNote, setSummaryNote] = useState('');
  const [deliverableUrl, setDeliverableUrl] = useState('');
  const [submissionFile, setSubmissionFile] = useState<File | null>(null);

  // Review state (HOD / Super Admin)
  const [reviewDecision, setReviewDecision] = useState<'Approved' | 'Revision Required'>('Approved');
  const [reviewFeedback, setReviewFeedback] = useState('');

  // Comment / Challenge state
  const [commentText, setCommentText] = useState('');
  const [commentType, setCommentType] = useState<'comment' | 'challenge'>('comment');

  // Reassign / Edit state (HOD / Super Admin)
  const [reassignId, setReassignId] = useState(task.assignedToId || '');

  const isReviewer = currentUser.role === 'HOD' || currentUser.role === 'SUPER_ADMIN';
  const isAssignee = task.assignedToId === currentUser.id;
  const effStatus = task.effectiveStatus || task.status;
  const canStart = isAssignee && (task.status === 'Pending' || task.status === 'Revision Required');
  const canSubmit =
    isAssignee &&
    (task.status === 'Pending' ||
      task.status === 'In Progress' ||
      task.status === 'Revision Required' ||
      task.status === 'Overdue');
  const canReview =
    isReviewer &&
    task.status === 'Submitted for Review' &&
    (!isAssignee || currentUser.role === 'SUPER_ADMIN');

  const activeMembers = users.filter((u) => u.isActive && u.role !== 'SUPER_ADMIN');

  const handleStartTask = async () => {
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'In Progress' }),
      });
      await onRefresh();
      onNotify('Task status updated to In Progress.');
    } catch (err: any) {
      setError(err.message || 'Unable to start task.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitWork = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      let attachmentPayload: { fileName: string; mimeType: string; base64Data: string } | undefined;
      if (submissionFile) {
        attachmentPayload = await readFileAsBase64(submissionFile);
      }
      await apiRequest(`/api/tasks/${task.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          summaryNote: summaryNote.trim(),
          deliverableUrl: deliverableUrl.trim() || undefined,
          attachment: attachmentPayload,
        }),
      });
      setSummaryNote('');
      setDeliverableUrl('');
      setSubmissionFile(null);
      setShowSubmitForm(false);
      await onRefresh();
      onNotify('Work submitted for HOD review.');
    } catch (err: any) {
      setError(err.message || 'Unable to submit work.');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/tasks/${task.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision: reviewDecision,
          feedback: reviewFeedback.trim(),
        }),
      });
      setReviewFeedback('');
      await onRefresh();
      onNotify(`Submission marked as ${reviewDecision}.`);
    } catch (err: any) {
      setError(err.message || 'Unable to save review decision.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/tasks/${task.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          content: commentText.trim(),
          commentType,
        }),
      });
      setCommentText('');
      await onRefresh();
      onNotify(commentType === 'challenge' ? 'Challenge reported to HOD.' : 'Comment added.');
    } catch (err: any) {
      setError(err.message || 'Unable to post message.');
    } finally {
      setBusy(false);
    }
  };

  const handleReassign = async () => {
    if (!reassignId || reassignId === task.assignedToId) return;
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedToId: reassignId }),
      });
      await onRefresh();
      onNotify('Task reassigned.');
    } catch (err: any) {
      setError(err.message || 'Unable to reassign task.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelTask = async () => {
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Cancelled' }),
      });
      await onRefresh();
      onNotify('Task cancelled.');
    } catch (err: any) {
      setError(err.message || 'Unable to cancel task.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#292D25]/45 flex justify-end">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Task details: ${task.title}`}
        className="bg-[#FFFDF5] w-full max-w-2xl h-full overflow-y-auto shadow-xl border-l border-[#A8B28B]/45 flex flex-col"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-[#FFFDF5] border-b border-[#A8B28B]/30 px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#292D25]/65 mb-1">
              <span className="font-mono-tabular">{task.id.slice(0, 8)}</span>
              <span aria-hidden="true">·</span>
              <span>{task.priority} Priority</span>
              <span aria-hidden="true">·</span>
              <StatusText status={effStatus} />
            </div>
            <h2 className="text-lg font-bold text-[#292D25]">{task.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close task details"
            className="p-2 rounded-lg text-[#292D25]/60 hover:bg-[#F7F5E9] hover:text-[#292D25]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {error && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {/* Metadata grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-[#A8B28B]/25 text-xs">
            <div>
              <p className="text-[#292D25]/60 mb-1">Assigned Member</p>
              <p className="font-semibold text-[#292D25]">{task.assignedToName || 'Unassigned'}</p>
            </div>
            <div>
              <p className="text-[#292D25]/60 mb-1">Created By</p>
              <p className="font-semibold text-[#292D25]">{task.createdByName || 'HOD'}</p>
            </div>
            <div>
              <p className="text-[#292D25]/60 mb-1">Start Date</p>
              <p className="font-mono-tabular font-semibold text-[#292D25]">{task.startDate.slice(0, 10)}</p>
            </div>
            <div>
              <p className="text-[#292D25]/60 mb-1">Deadline</p>
              <p className="font-mono-tabular font-semibold text-[#292D25]">{task.deadline.slice(0, 10)}</p>
            </div>
          </div>

          {/* Description & Instructions */}
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#292D25]/60 mb-1.5">Description</h3>
              <p className="text-sm text-[#292D25] whitespace-pre-line">
                {task.description || 'No description provided.'}
              </p>
            </div>
            {task.instructions && (
              <div className="p-4 rounded-xl bg-[#F7F5E9] border border-[#A8B28B]/30">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#354629] mb-1">Instructions</h3>
                <p className="text-sm text-[#292D25] whitespace-pre-line">{task.instructions}</p>
              </div>
            )}
          </div>

          {/* Attachments */}
          {task.attachments.length > 0 && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#292D25]/60 mb-2">Attachments</h3>
              <div className="space-y-2">
                {task.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={`/api/attachments/${att.id}`}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white border border-[#A8B28B]/35 hover:border-[#657442] text-xs transition-colors"
                  >
                    <span className="flex items-center gap-2 font-medium text-[#292D25]">
                      <Paperclip className="w-3.5 h-3.5 text-[#657442]" />
                      <span>{att.fileName}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#354629] font-semibold">
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Member Action Controls */}
          {(canStart || canSubmit) && (
            <div className="p-4 rounded-xl bg-white border border-[#A8B28B]/40 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#292D25]">Your Task Actions</h3>
                  <p className="text-xs text-[#292D25]/65">
                    {task.status === 'Revision Required'
                      ? 'Review the HOD feedback below, make updates, and resubmit.'
                      : 'Update progress or submit completed work for HOD verification.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canStart && task.status !== 'In Progress' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleStartTask}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#657442] text-xs font-semibold text-[#354629] hover:bg-[#F7F5E9]"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Start Task</span>
                    </button>
                  )}
                  {canSubmit && !showSubmitForm && (
                    <button
                      type="button"
                      onClick={() => setShowSubmitForm(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#354629] hover:bg-[#29361F] text-[#FFFDF5] text-xs font-semibold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{task.status === 'Revision Required' ? 'Resubmit Work' : 'Submit for Review'}</span>
                    </button>
                  )}
                </div>
              </div>

              {showSubmitForm && (
                <form onSubmit={handleSubmitWork} className="space-y-3 pt-3 border-t border-[#A8B28B]/25">
                  <div>
                    <label htmlFor="sub-note" className="block text-xs font-semibold text-[#292D25] mb-1">
                      Completion Summary
                    </label>
                    <textarea
                      id="sub-note"
                      rows={3}
                      required
                      value={summaryNote}
                      onChange={(e) => setSummaryNote(e.target.value)}
                      placeholder="Summarize what you completed and any notes for the HOD..."
                      className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-[#FFFDF5] text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sub-url" className="block text-xs font-semibold text-[#292D25] mb-1">
                      Deliverable Link (Optional)
                    </label>
                    <input
                      id="sub-url"
                      type="url"
                      value={deliverableUrl}
                      onChange={(e) => setDeliverableUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-[#FFFDF5] text-sm"
                    />
                  </div>
                  {allowFileUploads && (
                    <div>
                      <label htmlFor="sub-file" className="block text-xs font-semibold text-[#292D25] mb-1">
                        Upload Completed File (Optional, max 5MB)
                      </label>
                      <input
                        id="sub-file"
                        type="file"
                        onChange={(e) => setSubmissionFile(e.target.files?.[0] || null)}
                        className="w-full text-xs text-[#292D25]"
                      />
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSubmitForm(false)}
                      className="px-3 py-1.5 rounded-xl border border-[#A8B28B]/45 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-1.5 rounded-xl bg-[#354629] text-[#FFFDF5] text-xs font-semibold"
                    >
                      {busy ? 'Submitting...' : 'Submit for HOD Review'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* HOD Review Panel */}
          {canReview && (
            <form onSubmit={handleReviewSubmit} className="p-4 rounded-xl bg-white border border-[#657442]/50 space-y-3">
              <h3 className="text-sm font-bold text-[#292D25]">HOD Verification & Approval</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[#A8B28B]/45 cursor-pointer text-xs font-semibold">
                  <input
                    type="radio"
                    name="reviewDecision"
                    checked={reviewDecision === 'Approved'}
                    onChange={() => setReviewDecision('Approved')}
                  />
                  <CheckCircle2 className="w-4 h-4 text-[#354629]" />
                  <span>Approve Submission</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[#A8B28B]/45 cursor-pointer text-xs font-semibold">
                  <input
                    type="radio"
                    name="reviewDecision"
                    checked={reviewDecision === 'Revision Required'}
                    onChange={() => setReviewDecision('Revision Required')}
                  />
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>Request Revisions</span>
                </label>
              </div>
              <div>
                <label htmlFor="review-fb" className="block text-xs font-semibold text-[#292D25] mb-1">
                  Feedback {reviewDecision === 'Revision Required' ? '(Required)' : '(Optional)'}
                </label>
                <textarea
                  id="review-fb"
                  rows={2}
                  required={reviewDecision === 'Revision Required'}
                  value={reviewFeedback}
                  onChange={(e) => setReviewFeedback(e.target.value)}
                  placeholder="Provide clear review comments or revision instructions..."
                  className="w-full px-3 py-2 rounded-xl border border-[#A8B28B]/55 text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[#354629] hover:bg-[#29361F] text-[#FFFDF5] text-xs font-semibold"
                >
                  {busy ? 'Recording...' : 'Record Review Decision'}
                </button>
              </div>
            </form>
          )}

          {/* HOD Management Controls (Reassign / Cancel) */}
          {isReviewer && task.status !== 'Approved' && task.status !== 'Cancelled' && (
            <div className="p-4 rounded-xl bg-white border border-[#A8B28B]/35 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1">
                <label htmlFor="reassign-select" className="block text-xs font-semibold text-[#292D25] mb-1">
                  Reassign Task
                </label>
                <div className="flex gap-2">
                  <select
                    id="reassign-select"
                    value={reassignId}
                    onChange={(e) => setReassignId(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-[#A8B28B]/55 text-xs bg-white"
                  >
                    <option value="">Select member</option>
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.teamUnit})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || !reassignId || reassignId === task.assignedToId}
                    onClick={handleReassign}
                    className="px-3 py-2 rounded-xl border border-[#657442] text-xs font-semibold text-[#354629] disabled:opacity-40"
                  >
                    Reassign
                  </button>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleCancelTask}
                className="px-3 py-2 rounded-xl border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                Cancel Task
              </button>
            </div>
          )}

          {/* Submissions History */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#292D25]/60 mb-2">
              Submissions & Review History ({task.submissions.length})
            </h3>
            {task.submissions.length === 0 ? (
              <p className="text-xs text-[#292D25]/60 py-3">Submitted tasks will appear here.</p>
            ) : (
              <div className="space-y-3">
                {task.submissions.map((sub) => (
                  <div key={sub.id} className="p-4 rounded-xl bg-white border border-[#A8B28B]/35 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#292D25]">{sub.submittedByName}</span>
                      <span className="font-mono-tabular text-[#292D25]/60">
                        {new Date(sub.submittedAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-sm text-[#292D25]">{sub.summaryNote}</p>
                    {sub.deliverableUrl && (
                      <a
                        href={sub.deliverableUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#354629] font-semibold hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Deliverable Link</span>
                      </a>
                    )}
                    <div className="pt-2 border-t border-[#A8B28B]/20 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#354629]">Status: {sub.reviewStatus}</span>
                      {sub.reviewedByName && (
                        <span className="text-[#292D25]/60">Reviewed by {sub.reviewedByName}</span>
                      )}
                    </div>
                    {sub.reviewFeedback && (
                      <p className="p-2.5 rounded-lg bg-[#F7F5E9] text-[#292D25]">
                        <span className="font-semibold">Feedback: </span>
                        {sub.reviewFeedback}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Comments & Challenges */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#292D25]/60 mb-2">
              Comments & Reported Challenges ({task.comments.length})
            </h3>
            <div className="space-y-2 mb-3">
              {task.comments.map((c) => (
                <div
                  key={c.id}
                  className={`p-3 rounded-xl border text-xs ${
                    c.commentType === 'challenge'
                      ? 'bg-amber-50/70 border-amber-200'
                      : 'bg-white border-[#A8B28B]/30'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-[#292D25]">
                      {c.authorName}
                      {c.commentType === 'challenge' ? ' · Challenge Reported' : ''}
                    </span>
                    <span className="font-mono-tabular text-[#292D25]/55">
                      {new Date(c.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-sm text-[#292D25]">{c.content}</p>
                </div>
              ))}
            </div>

            <form onSubmit={handlePostComment} className="space-y-2">
              <div className="flex items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={commentType === 'comment'}
                    onChange={() => setCommentType('comment')}
                  />
                  <MessageSquare className="w-3.5 h-3.5 text-[#657442]" />
                  <span>Comment</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={commentType === 'challenge'}
                    onChange={() => setCommentType('challenge')}
                  />
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                  <span>Report Challenge / Request Help</span>
                </label>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={
                    commentType === 'challenge'
                      ? 'Describe the blocker or support needed...'
                      : 'Write a task comment...'
                  }
                  className="flex-1 px-3 py-2 rounded-xl border border-[#A8B28B]/55 bg-white text-sm"
                />
                <button
                  type="submit"
                  disabled={busy || !commentText.trim()}
                  className="px-4 py-2 rounded-xl bg-[#657442] hover:bg-[#354629] text-[#FFFDF5] text-xs font-semibold disabled:opacity-50"
                >
                  Post
                </button>
              </div>
            </form>
          </div>

          {/* Activity Timeline */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#292D25]/60 mb-2">
              Activity History
            </h3>
            <div className="space-y-2">
              {task.activityLogs.map((log) => (
                <div key={log.id} className="flex items-start justify-between gap-3 text-xs py-1.5 border-b border-[#A8B28B]/15">
                  <div className="flex items-start gap-2">
                    <Clock className="w-3.5 h-3.5 text-[#657442] mt-0.5 shrink-0" />
                    <span>
                      <strong className="text-[#292D25]">{log.actorName}</strong>: {log.details || log.action}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-[#292D25]/55 shrink-0">
                    {new Date(log.createdAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
