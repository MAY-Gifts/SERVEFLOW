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
import { AnimatePresence, motion } from 'motion/react';
import { ConfirmDialog, SF_EASE, SF_MOTION, StatusText } from './DesignSystem';
import { apiRequest, readFileAsBase64 } from '../utils/apiClient';
import type { DepartmentTask, UserProfile } from '../types';

export { StatusText };

interface TaskDetailDrawerProps {
  task: DepartmentTask | null;
  currentUser: UserProfile;
  users: UserProfile[];
  allowFileUploads: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fieldClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-sm text-[#1C3029] placeholder:text-[#718177]/65 transition-colors focus:outline-none focus:border-[#073B30] focus:ring-2 focus:ring-[#073B30]/15';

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
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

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

  // Reassign state (HOD / Super Admin)
  const [reassignId, setReassignId] = useState(task?.assignedToId || '');

  const isReviewer = currentUser.role === 'HOD' || currentUser.role === 'SUPER_ADMIN';
  const activeMembers = users.filter((u) => u.isActive && u.role !== 'SUPER_ADMIN');

  const handleStartTask = async () => {
    if (!task) return;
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
    if (!task) return;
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
    if (!task) return;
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
    if (!task || !commentText.trim()) return;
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
    if (!task || !reassignId || reassignId === task.assignedToId) return;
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
    if (!task) return;
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Cancelled' }),
      });
      setConfirmCancelOpen(false);
      await onRefresh();
      onNotify('Task cancelled.');
    } catch (err: any) {
      setError(err.message || 'Unable to cancel task.');
    } finally {
      setBusy(false);
    }
  };

  const isAssignee = task ? task.assignedToId === currentUser.id : false;
  const effStatus = task ? task.effectiveStatus || task.status : '';
  const canStart = task ? isAssignee && (task.status === 'Pending' || task.status === 'Revision Required') : false;
  const canSubmit = task
    ? isAssignee &&
      (task.status === 'Pending' ||
        task.status === 'In Progress' ||
        task.status === 'Revision Required' ||
        task.status === 'Overdue')
    : false;
  const canReview = task
    ? isReviewer &&
      task.status === 'Submitted for Review' &&
      (!isAssignee || currentUser.role === 'SUPER_ADMIN')
    : false;

  return (
    <>
      <AnimatePresence>
        {task && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={SF_MOTION.modal}
              onClick={onClose}
              className="fixed inset-0 bg-[#1C3029]/40 backdrop-blur-xs"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`Task details: ${task.title}`}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.26, ease: SF_EASE }}
              className="relative z-10 bg-[#FFFFFF] w-full max-w-2xl h-full overflow-y-auto shadow-2xl border-l border-[#78865A]/25 flex flex-col"
            >
              {/* Header */}
              <div className="sticky top-0 z-10 bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#78865A]/20 px-6 py-4 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#718177] mb-1">
                    <span className="font-mono-tabular">{task.id.slice(0, 8)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{task.priority} Priority</span>
                    <span aria-hidden="true">·</span>
                    <StatusText status={effStatus} />
                  </div>
                  <h2 className="text-lg font-bold text-[#1C3029]">{task.title}</h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close task details"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#718177] hover:bg-[#F5F3E9] hover:text-[#1C3029] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-6 flex-1">
                {error && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
                  >
                    {error}
                  </div>
                )}

                {/* Metadata grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-[#78865A]/15 text-xs">
                  <div>
                    <p className="text-[#718177] mb-1">Assigned Member</p>
                    <p className="font-semibold text-[#1C3029]">{task.assignedToName || 'Unassigned'}</p>
                  </div>
                  <div>
                    <p className="text-[#718177] mb-1">Created By</p>
                    <p className="font-semibold text-[#1C3029]">{task.createdByName || 'HOD'}</p>
                  </div>
                  <div>
                    <p className="text-[#718177] mb-1">Start Date</p>
                    <p className="font-mono-tabular font-semibold text-[#1C3029]">
                      {task.startDate.slice(0, 10)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#718177] mb-1">Deadline</p>
                    <p className="font-mono-tabular font-semibold text-[#1C3029]">
                      {task.deadline.slice(0, 10)}
                    </p>
                  </div>
                </div>

                {/* Description & Instructions */}
                <div className="space-y-4">
                  <div>
                    <h3 className="text-xs font-semibold text-[#718177] mb-1.5">Description</h3>
                    <p className="text-sm text-[#1C3029] leading-relaxed whitespace-pre-line">
                      {task.description || 'No description provided.'}
                    </p>
                  </div>
                  {task.instructions && (
                    <div className="p-4 rounded-xl bg-[#F5F3E9] border border-[#78865A]/20">
                      <h3 className="text-xs font-semibold text-[#073B30] mb-1">Instructions & Technical Notes</h3>
                      <p className="text-sm text-[#1C3029] leading-relaxed whitespace-pre-line">
                        {task.instructions}
                      </p>
                    </div>
                  )}
                </div>

                {/* Attachments */}
                {task.attachments.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold text-[#718177] mb-2">Files & Resources</h3>
                    <div className="space-y-2">
                      {task.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={`/api/attachments/${att.id}`}
                          className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#F5F3E9]/50 border border-[#78865A]/25 hover:border-[#073B30] text-xs transition-colors"
                        >
                          <span className="flex items-center gap-2 font-medium text-[#1C3029]">
                            <Paperclip className="w-3.5 h-3.5 text-[#78865A]" />
                            <span>{att.fileName}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-[#073B30] font-semibold">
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
                  <div className="p-5 rounded-2xl bg-[#F5F3E9]/60 border border-[#78865A]/25 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#1C3029]">Task Actions</h3>
                        <p className="text-xs text-[#718177] mt-0.5">
                          {task.status === 'Revision Required'
                            ? 'Review the HOD feedback below, make updates, and resubmit.'
                            : 'Update progress or submit completed work for HOD verification.'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {canStart && task.status !== 'In Progress' && (
                          <motion.button
                            type="button"
                            disabled={busy}
                            whileTap={{ scale: 0.98 }}
                            transition={SF_MOTION.buttonTap}
                            onClick={handleStartTask}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#073B30]/40 bg-[#FFFFFF] text-xs font-semibold text-[#073B30] hover:bg-[#DDF2E8]/50 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Start Task</span>
                          </motion.button>
                        )}
                        {canSubmit && !showSubmitForm && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.98 }}
                            transition={SF_MOTION.buttonTap}
                            onClick={() => setShowSubmitForm(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {task.status === 'Revision Required' ? 'Resubmit Work' : 'Submit for Review'}
                            </span>
                          </motion.button>
                        )}
                      </div>
                    </div>

                    <AnimatePresence>
                      {showSubmitForm && (
                        <motion.form
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={SF_MOTION.dropdown}
                          onSubmit={handleSubmitWork}
                          className="space-y-3 pt-4 border-t border-[#78865A]/20"
                        >
                          <div>
                            <label htmlFor="sub-note" className="block text-xs font-semibold text-[#1C3029] mb-1">
                              Completion Summary
                            </label>
                            <textarea
                              id="sub-note"
                              rows={3}
                              required
                              value={summaryNote}
                              onChange={(e) => setSummaryNote(e.target.value)}
                              placeholder="Summarize what you completed and any notes for the HOD..."
                              className={fieldClass}
                            />
                          </div>
                          <div>
                            <label htmlFor="sub-url" className="block text-xs font-semibold text-[#1C3029] mb-1">
                              Deliverable Link (Optional)
                            </label>
                            <input
                              id="sub-url"
                              type="url"
                              value={deliverableUrl}
                              onChange={(e) => setDeliverableUrl(e.target.value)}
                              placeholder="https://drive.google.com/..."
                              className={fieldClass}
                            />
                          </div>
                          {allowFileUploads && (
                            <div>
                              <label htmlFor="sub-file" className="block text-xs font-semibold text-[#1C3029] mb-1">
                                Upload Completed File (Optional, max 5MB)
                              </label>
                              <input
                                id="sub-file"
                                type="file"
                                onChange={(e) => setSubmissionFile(e.target.files?.[0] || null)}
                                className="w-full text-xs text-[#1C3029] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#DDF2E8] file:text-[#073B30] file:font-semibold"
                              />
                            </div>
                          )}
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowSubmitForm(false)}
                              className="px-3.5 py-2 rounded-xl border border-[#78865A]/35 bg-[#FFFFFF] text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <motion.button
                              type="submit"
                              disabled={busy}
                              whileTap={{ scale: 0.98 }}
                              transition={SF_MOTION.buttonTap}
                              className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                            >
                              {busy ? 'Submitting...' : 'Submit for HOD Review'}
                            </motion.button>
                          </div>
                        </motion.form>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* HOD Review Panel */}
                {canReview && (
                  <form
                    onSubmit={handleReviewSubmit}
                    className="p-5 rounded-2xl bg-[#DDF2E8]/40 border border-[#073B30]/20 space-y-3.5"
                  >
                    <h3 className="text-sm font-bold text-[#073B30]">HOD Verification & Approval</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label
                        className={`flex items-center gap-2 p-3 rounded-xl border cursor-pointer text-xs font-semibold transition-colors ${
                          reviewDecision === 'Approved'
                            ? 'bg-[#FFFFFF] border-[#073B30] text-[#073B30]'
                            : 'bg-[#FFFFFF]/70 border-[#78865A]/30 text-[#1C3029]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="reviewDecision"
                          checked={reviewDecision === 'Approved'}
                          onChange={() => setReviewDecision('Approved')}
                          className="accent-[#073B30]"
                        />
                        <CheckCircle2 className="w-4 h-4 text-[#073B30]" />
                        <span>Approve Submission</span>
                      </label>
                      <label
                        className={`flex items-center gap-2 p-3 rounded-xl border cursor-pointer text-xs font-semibold transition-colors ${
                          reviewDecision === 'Revision Required'
                            ? 'bg-[#FFFFFF] border-amber-600 text-amber-800'
                            : 'bg-[#FFFFFF]/70 border-[#78865A]/30 text-[#1C3029]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="reviewDecision"
                          checked={reviewDecision === 'Revision Required'}
                          onChange={() => setReviewDecision('Revision Required')}
                          className="accent-amber-700"
                        />
                        <AlertTriangle className="w-4 h-4 text-amber-700" />
                        <span>Request Revisions</span>
                      </label>
                    </div>
                    <div>
                      <label htmlFor="review-fb" className="block text-xs font-semibold text-[#1C3029] mb-1">
                        Feedback {reviewDecision === 'Revision Required' ? '(Required)' : '(Optional)'}
                      </label>
                      <textarea
                        id="review-fb"
                        rows={2}
                        required={reviewDecision === 'Revision Required'}
                        value={reviewFeedback}
                        onChange={(e) => setReviewFeedback(e.target.value)}
                        placeholder="Provide clear review comments or revision instructions..."
                        className={fieldClass}
                      />
                    </div>
                    <div className="flex justify-end">
                      <motion.button
                        type="submit"
                        disabled={busy}
                        whileTap={{ scale: 0.98 }}
                        transition={SF_MOTION.buttonTap}
                        className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                      >
                        {busy ? 'Recording...' : 'Record Review Decision'}
                      </motion.button>
                    </div>
                  </form>
                )}

                {/* HOD Management Controls (Reassign / Cancel) */}
                {isReviewer && task.status !== 'Approved' && task.status !== 'Cancelled' && (
                  <div className="p-4 rounded-xl bg-[#F5F3E9]/50 border border-[#78865A]/20 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div className="flex-1">
                      <label htmlFor="reassign-select" className="block text-xs font-semibold text-[#1C3029] mb-1">
                        Reassign Task
                      </label>
                      <div className="flex gap-2">
                        <select
                          id="reassign-select"
                          value={reassignId || task.assignedToId || ''}
                          onChange={(e) => setReassignId(e.target.value)}
                          className="flex-1 px-3 py-2 rounded-xl border border-[#78865A]/35 text-xs bg-[#FFFFFF] text-[#1C3029]"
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
                          className="px-3.5 py-2 rounded-xl border border-[#073B30]/40 bg-[#FFFFFF] text-xs font-semibold text-[#073B30] disabled:opacity-40 hover:bg-[#DDF2E8]/40 cursor-pointer"
                        >
                          Reassign
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmCancelOpen(true)}
                      className="px-3.5 py-2 rounded-xl border border-red-200 bg-[#FFFFFF] text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer whitespace-nowrap"
                    >
                      Cancel Task
                    </button>
                  </div>
                )}

                {/* Submissions History */}
                <div className="pt-2 border-t border-[#78865A]/15">
                  <h3 className="text-xs font-semibold text-[#718177] mb-3">
                    Submissions & Review History ({task.submissions.length})
                  </h3>
                  {task.submissions.length === 0 ? (
                    <p className="text-xs text-[#718177] py-2">Submitted tasks will appear here.</p>
                  ) : (
                    <div className="space-y-3">
                      {task.submissions.map((sub) => (
                        <div
                          key={sub.id}
                          className="p-4 rounded-xl bg-[#F5F3E9]/45 border border-[#78865A]/20 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#1C3029]">{sub.submittedByName}</span>
                            <span className="font-mono-tabular text-[#718177]">
                              {new Date(sub.submittedAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-sm text-[#1C3029]">{sub.summaryNote}</p>
                          {(() => {
                            if (!sub.deliverableUrl) return null;
                            try {
                              const parsed = new URL(sub.deliverableUrl);
                              if (!['http:', 'https:'].includes(parsed.protocol)) return null;
                              return (
                                <a
                                  href={parsed.toString()}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[#073B30] font-semibold hover:underline"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>Open Deliverable Link</span>
                                </a>
                              );
                            } catch {
                              return null;
                            }
                          })()}
                          <div className="pt-2 border-t border-[#78865A]/15 flex flex-wrap items-center justify-between gap-2">
                            <StatusText status={sub.reviewStatus} />
                            {sub.reviewedByName && (
                              <span className="text-[#718177]">Reviewed by {sub.reviewedByName}</span>
                            )}
                          </div>
                          {sub.reviewFeedback && (
                            <p className="p-2.5 rounded-lg bg-[#FFFFFF] border border-[#78865A]/15 text-[#1C3029]">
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
                <div className="pt-2 border-t border-[#78865A]/15">
                  <h3 className="text-xs font-semibold text-[#718177] mb-3">
                    Comments & Reported Challenges ({task.comments.length})
                  </h3>
                  <div className="space-y-2.5 mb-4">
                    {task.comments.map((c) => (
                      <div
                        key={c.id}
                        className={`p-3.5 rounded-xl border text-xs ${
                          c.commentType === 'challenge'
                            ? 'bg-amber-50/70 border-amber-200'
                            : 'bg-[#F5F3E9]/45 border-[#78865A]/20'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1 gap-2">
                          <span className="font-semibold text-[#1C3029]">
                            {c.authorName}
                            {c.commentType === 'challenge' ? ' · Challenge Reported' : ''}
                          </span>
                          <span className="font-mono-tabular text-[#718177]">
                            {new Date(c.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-sm text-[#1C3029]">{c.content}</p>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handlePostComment} className="space-y-2.5">
                    <div className="flex items-center gap-4 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#1C3029]">
                        <input
                          type="radio"
                          checked={commentType === 'comment'}
                          onChange={() => setCommentType('comment')}
                          className="accent-[#073B30]"
                        />
                        <MessageSquare className="w-3.5 h-3.5 text-[#78865A]" />
                        <span>Comment</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#1C3029]">
                        <input
                          type="radio"
                          checked={commentType === 'challenge'}
                          onChange={() => setCommentType('challenge')}
                          className="accent-amber-700"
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
                        className={fieldClass}
                      />
                      <motion.button
                        type="submit"
                        disabled={busy || !commentText.trim()}
                        whileTap={{ scale: 0.97 }}
                        transition={SF_MOTION.buttonTap}
                        className="px-4 py-2 rounded-xl bg-[#073B30] hover:bg-[#174D3C] text-[#FFFFFF] text-xs font-semibold disabled:opacity-45 cursor-pointer shrink-0"
                      >
                        Post
                      </motion.button>
                    </div>
                  </form>
                </div>

                {/* Activity Timeline */}
                <div className="pt-2 border-t border-[#78865A]/15">
                  <h3 className="text-xs font-semibold text-[#718177] mb-2.5">Activity History</h3>
                  <div className="divide-y divide-[#78865A]/10">
                    {task.activityLogs.map((log) => (
                      <div key={log.id} className="flex items-start justify-between gap-3 text-xs py-2">
                        <div className="flex items-start gap-2">
                          <Clock className="w-3.5 h-3.5 text-[#78865A] mt-0.5 shrink-0" />
                          <span className="text-[#1C3029]">
                            <strong className="font-semibold">{log.actorName}</strong>: {log.details || log.action}
                          </span>
                        </div>
                        <span className="font-mono-tabular text-[#718177] shrink-0">
                          {new Date(log.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={confirmCancelOpen}
        title="Cancel this task?"
        message={`"${task?.title || 'This task'}" will be marked Cancelled and excluded from active completion targets.`}
        confirmLabel="Cancel Task"
        cancelLabel="Keep Task"
        variant="danger"
        busy={busy}
        onConfirm={handleCancelTask}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </>
  );
}
