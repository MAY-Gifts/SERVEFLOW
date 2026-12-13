import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { MemberWorkloadSummary, StatusBreakdownItem } from '../utils/dashboardAnalytics';

/* ---------------- MOTION TIMING & EASING TOKENS ---------------- */
export const SF_EASE = [0.16, 1, 0.3, 1] as const;

export const SF_MOTION = {
  buttonTap: { duration: 0.13, ease: SF_EASE },
  hover: { duration: 0.16, ease: SF_EASE },
  dropdown: { duration: 0.2, ease: SF_EASE },
  modal: { duration: 0.24, ease: SF_EASE },
  page: { duration: 0.28, ease: SF_EASE },
  staggerChild: { duration: 0.42, ease: SF_EASE },
};

/* ---------------- ANIMATED COUNTER ---------------- */
export function AnimatedCounter({
  value,
  suffix = '',
  className = '',
}: {
  value: number;
  suffix?: string;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState(prefersReduced ? value : 0);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const startVal = display;
    const delta = value - startVal;
    if (delta === 0) {
      setDisplay(value);
      return;
    }

    const duration = 420;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Ease out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + delta * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, prefersReduced]);

  return (
    <span className={`font-mono-tabular tabular-nums ${className}`}>
      {display}
      {suffix}
    </span>
  );
}

/* ---------------- STAGGER CONTAINERS ---------------- */
export function StaggerGrid({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.055,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerCard({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 10 },
        visible: {
          opacity: 1,
          y: 0,
          transition: SF_MOTION.staggerChild,
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* ---------------- STATUS INDICATOR (NON-PILL, ICON/COLOR + TEXT) ---------------- */
export function StatusText({ status }: { status: string }) {
  let colorClass = 'text-[#1C3029] font-semibold';
  let indicatorColor = 'bg-[#718177]';

  if (status === 'Approved' || status === 'Completed' || status === 'Active') {
    colorClass = 'text-[#073B30] font-semibold';
    indicatorColor = 'bg-[#073B30]';
  } else if (status === 'Submitted for Review') {
    colorClass = 'text-[#174D3C] font-semibold';
    indicatorColor = 'bg-[#174D3C]';
  } else if (status === 'Revision Required') {
    colorClass = 'text-amber-800 font-semibold';
    indicatorColor = 'bg-amber-600';
  } else if (status === 'Overdue' || status === 'Inactive') {
    colorClass = 'text-red-700 font-semibold';
    indicatorColor = 'bg-red-600';
  } else if (status === 'In Progress') {
    colorClass = 'text-[#78865A] font-semibold';
    indicatorColor = 'bg-[#78865A]';
  } else if (status === 'Cancelled') {
    colorClass = 'text-[#718177] line-through';
    indicatorColor = 'bg-[#718177]/50';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap ${colorClass}`}>
      <span className={`w-1.5 h-1.5 rounded-xs shrink-0 ${indicatorColor}`} aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}

/* ---------------- ANIMATED PROGRESS BAR ---------------- */
export function AnimatedProgressBar({
  value,
  fillColor = '#073B30',
  trackColor = '#DDF2E8',
  heightClass = 'h-2',
}: {
  value: number;
  fillColor?: string;
  trackColor?: string;
  heightClass?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`w-full ${heightClass} rounded-full overflow-hidden`}
      style={{ backgroundColor: trackColor }}
    >
      <motion.div
        initial={{ scaleX: 0 }}
        animate={{ scaleX: clamped / 100 }}
        transition={{ duration: 0.55, ease: SF_EASE }}
        style={{ backgroundColor: fillColor, transformOrigin: 'left center' }}
        className="w-full h-full rounded-full"
      />
    </div>
  );
}

/* ---------------- REAL-DATA STATUS DISTRIBUTION CHART ---------------- */
export function StatusDistributionChart({
  items,
  emptyMessage = 'Task distribution will appear once tasks are assigned.',
}: {
  items: StatusBreakdownItem[];
  emptyMessage?: string;
}) {
  if (items.length === 0) {
    return (
      <p className="text-xs text-[#718177] py-6 text-center">{emptyMessage}</p>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.label} className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#1C3029]">{item.label}</span>
            <span className="font-mono-tabular text-[#718177]">
              <strong className="text-[#1C3029]">{item.count}</strong> · {item.percentage}%
            </span>
          </div>
          <AnimatedProgressBar
            value={item.percentage}
            fillColor={item.color}
            trackColor={item.trackColor}
            heightClass="h-2"
          />
        </div>
      ))}
    </div>
  );
}

/* ---------------- TEAM WORKLOAD VISUALIZATION ---------------- */
export function TeamWorkloadBars({
  workloads,
  emptyMessage = 'No active Media Team members registered yet.',
  limit = 5,
}: {
  workloads: MemberWorkloadSummary[];
  emptyMessage?: string;
  limit?: number;
}) {
  if (workloads.length === 0) {
    return <p className="text-xs text-[#718177] py-6 text-center">{emptyMessage}</p>;
  }

  return (
    <div className="space-y-3.5">
      {workloads.slice(0, limit).map((m) => {
        const rate = m.completionRate ?? 0;
        return (
          <div key={m.memberId} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-[#1C3029] truncate">{m.fullName}</p>
                <p className="text-[11px] text-[#718177] truncate">{m.teamUnit}</p>
              </div>
              <div className="text-right font-mono-tabular shrink-0">
                <span className="text-[#073B30] font-semibold">{m.approved} approved</span>
                <span className="text-[#718177]"> / {m.totalAssigned}</span>
                {m.overdue > 0 && (
                  <span className="text-red-700 font-semibold ml-2">· {m.overdue} overdue</span>
                )}
              </div>
            </div>
            <AnimatedProgressBar
              value={m.totalAssigned === 0 ? 0 : rate}
              fillColor={m.overdue > 0 ? '#78865A' : '#073B30'}
              trackColor="#F5F3E9"
              heightClass="h-1.5"
            />
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- SEGMENTED TABS WITH LAYOUTID INDICATOR ---------------- */
export function SegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
  layoutId = 'sf-segmented-tab',
}: {
  tabs: readonly T[];
  value: T;
  onChange: (next: T) => void;
  layoutId?: string;
}) {
  return (
    <div className="inline-flex p-1 rounded-xl bg-[#F5F3E9] border border-[#78865A]/25">
      {tabs.map((tab) => {
        const active = value === tab;
        return (
          <button
            key={tab}
            type="button"
            onClick={() => onChange(tab)}
            className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active ? 'text-[#FFFFFF]' : 'text-[#718177] hover:text-[#1C3029]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-lg bg-[#073B30] shadow-xs"
              />
            )}
            <span className="relative z-10">{tab}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- EMPTY STATE ---------------- */
export function EmptyState({
  title,
  description,
  action,
  icon: Icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SF_MOTION.page}
      className="bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl p-10 text-center space-y-2.5 shadow-xs"
    >
      {Icon && (
        <div className="w-10 h-10 rounded-xl bg-[#DDF2E8] text-[#073B30] flex items-center justify-center mx-auto mb-1">
          <Icon className="w-5 h-5" />
        </div>
      )}
      <p className="text-sm font-bold text-[#1C3029]">{title}</p>
      <p className="text-xs text-[#718177] max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="pt-3">{action}</div>}
    </motion.div>
  );
}

/* ---------------- CONFIRMATION DIALOG ---------------- */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SF_MOTION.modal}
            className="fixed inset-0 bg-[#1C3029]/40 backdrop-blur-xs"
            onClick={onCancel}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={SF_MOTION.modal}
            className="relative z-10 bg-[#FFFFFF] border border-[#78865A]/25 rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    variant === 'danger'
                      ? 'bg-red-50 text-red-700'
                      : 'bg-[#DDF2E8] text-[#073B30]'
                  }`}
                >
                  {variant === 'danger' ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <Info className="w-4 h-4" />
                  )}
                </div>
                <h3 id="confirm-dialog-title" className="text-sm font-bold text-[#1C3029]">
                  {title}
                </h3>
              </div>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Close confirmation"
                className="p-1.5 rounded-lg text-[#718177] hover:bg-[#F5F3E9] hover:text-[#1C3029] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#718177] leading-relaxed">{message}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="px-4 py-2 rounded-xl border border-[#78865A]/35 text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] transition-colors cursor-pointer whitespace-nowrap"
              >
                {cancelLabel}
              </button>
              <motion.button
                type="button"
                disabled={busy}
                whileTap={{ scale: 0.98 }}
                transition={SF_MOTION.buttonTap}
                onClick={onConfirm}
                className={`px-4 py-2 rounded-xl text-xs font-semibold text-[#FFFFFF] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                  variant === 'danger'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-[#073B30] hover:bg-[#174D3C]'
                }`}
              >
                {busy ? 'Processing...' : confirmLabel}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ---------------- DASHBOARD SKELETON LOADER ---------------- */
export function SkeletonDashboard() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading ServeFlow workspace"
      className="min-h-screen bg-[#F5F3E9] flex"
    >
      {/* Sidebar skeleton (desktop) */}
      <div className="hidden lg:flex w-[260px] shrink-0 bg-[#FFFFFF] border-r border-[#78865A]/20 flex-col p-5 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl sf-skeleton" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-24 rounded sf-skeleton" />
            <div className="h-2.5 w-16 rounded sf-skeleton" />
          </div>
        </div>
        <div className="space-y-2 pt-2">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="h-9 w-full rounded-xl sf-skeleton" />
          ))}
        </div>
      </div>

      {/* Main content skeleton */}
      <div className="flex-1 flex flex-col">
        <div className="bg-[#FFFFFF] border-b border-[#78865A]/20 px-6 py-4 flex items-center justify-between">
          <div className="space-y-1.5">
            <div className="h-3 w-40 rounded sf-skeleton" />
            <div className="h-5 w-32 rounded sf-skeleton" />
          </div>
          <div className="h-9 w-28 rounded-xl sf-skeleton" />
        </div>
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="h-28 rounded-2xl bg-[#FFFFFF] border border-[#78865A]/20 p-6 space-y-3">
            <div className="h-3 w-36 rounded sf-skeleton" />
            <div className="h-6 w-64 rounded sf-skeleton" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-24 rounded-2xl bg-[#FFFFFF] border border-[#78865A]/20 p-5 space-y-3"
              >
                <div className="h-3 w-24 rounded sf-skeleton" />
                <div className="h-7 w-14 rounded sf-skeleton" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="h-64 rounded-2xl bg-[#FFFFFF] border border-[#78865A]/20 p-6 space-y-3">
              <div className="h-4 w-40 rounded sf-skeleton" />
              <div className="h-3 w-full rounded sf-skeleton" />
              <div className="h-3 w-5/6 rounded sf-skeleton" />
              <div className="h-3 w-4/6 rounded sf-skeleton" />
            </div>
            <div className="h-64 rounded-2xl bg-[#FFFFFF] border border-[#78865A]/20 p-6 space-y-3">
              <div className="h-4 w-40 rounded sf-skeleton" />
              <div className="h-3 w-full rounded sf-skeleton" />
              <div className="h-3 w-5/6 rounded sf-skeleton" />
              <div className="h-3 w-4/6 rounded sf-skeleton" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- TOAST BANNER ---------------- */
export function ToastNotification({ message }: { message: string }) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: 16, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.97 }}
          transition={SF_MOTION.dropdown}
          className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 bg-[#073B30] text-[#FFFFFF] px-4 py-3 rounded-xl shadow-lg border border-[#174D3C] flex items-center gap-2.5 text-xs font-semibold"
        >
          <CheckCircle2 className="w-4 h-4 text-[#DDF2E8] shrink-0" />
          <span>{message}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
