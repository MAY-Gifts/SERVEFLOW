import React, { useState } from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { SF_EASE, SF_MOTION } from './DesignSystem';
import type { RoleCode, UserProfile } from '../types';

export interface NavItem {
  id: string;
  label: string;
  mobileLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface ShellLayoutProps {
  user: UserProfile;
  organizationName: string;
  departmentName: string;
  navItems: NavItem[];
  activeTab: string;
  unreadNotifications: number;
  onSelectTab: (tabId: string) => void;
  onOpenNotifications: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

function formatRoleLabel(role: RoleCode): string {
  if (role === 'SUPER_ADMIN') return 'Super Admin';
  if (role === 'HOD') return 'Head of Department';
  return 'Media Team Member';
}

export function ShellLayout({
  user,
  organizationName,
  departmentName,
  navItems,
  activeTab,
  unreadNotifications,
  onSelectTab,
  onOpenNotifications,
  onLogout,
  children,
}: ShellLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [tooltip, setTooltip] = useState<{ label: string; top: number } | null>(null);

  const activeNav = navItems.find((n) => n.id === activeTab);

  const handleNavClick = (id: string) => {
    setTooltip(null);
    onSelectTab(id);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = (isCollapsed: boolean, layoutScope: 'desktop' | 'mobile') => (
    <div className="flex flex-col h-full bg-[#FFFFFF] border-r border-[#78865A]/20">
      {/* Brand Bar */}
      <div
        className={`px-3.5 py-4 border-b border-[#78865A]/15 flex ${
          isCollapsed ? 'flex-col items-center gap-2.5' : 'items-center justify-between gap-2'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#073B30] text-[#FFFFFF] flex items-center justify-center font-extrabold text-sm shrink-0 shadow-xs">
            SF
          </div>
          {!isCollapsed && (
            <motion.div
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={SF_MOTION.hover}
              className="min-w-0"
            >
              <p className="text-sm font-extrabold tracking-tight text-[#1C3029] leading-none truncate">
                ServeFlow
              </p>
              <p className="text-[11px] font-medium text-[#78865A] mt-1 truncate">
                {departmentName}
              </p>
            </motion.div>
          )}
        </div>

        {layoutScope === 'desktop' ? (
          <button
            type="button"
            onClick={() => {
              setTooltip(null);
              setSidebarCollapsed(!isCollapsed);
            }}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex items-center justify-center w-7 h-7 rounded-lg text-[#718177] hover:bg-[#F5F3E9] hover:text-[#1C3029] transition-colors cursor-pointer shrink-0"
          >
            {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden w-9 h-9 flex items-center justify-center rounded-xl text-[#718177] hover:bg-[#F5F3E9] hover:text-[#1C3029] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              onMouseEnter={(e) => {
                if (!isCollapsed) return;
                const rect = e.currentTarget.getBoundingClientRect();
                setTooltip({ label: item.label, top: rect.top + rect.height / 2 });
              }}
              onMouseLeave={() => setTooltip(null)}
              aria-label={isCollapsed ? item.label : undefined}
              aria-current={active ? 'page' : undefined}
              className={`relative w-full min-h-[40px] flex items-center ${
                isCollapsed ? 'justify-center' : 'justify-between'
              } gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                active ? 'text-[#FFFFFF]' : 'text-[#1C3029]/80 hover:bg-[#DDF2E8]/60 hover:text-[#073B30]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={`sf-nav-pill-${layoutScope}`}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-[#073B30] shadow-xs"
                />
              )}
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#DDF2E8]' : 'text-[#78865A]'}`} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!isCollapsed && typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`relative z-10 text-[10px] font-mono-tabular px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-[#174D3C] text-[#FFFFFF]' : 'bg-[#DDF2E8] text-[#073B30]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-3 border-t border-[#78865A]/15 space-y-2.5 bg-[#F5F3E9]/45">
        <div
          className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-2.5 px-1'}`}
          title={isCollapsed ? `${user.fullName} (${formatRoleLabel(user.role)})` : undefined}
        >
          <div className="w-8 h-8 rounded-full bg-[#174D3C] text-[#FFFFFF] text-xs font-bold flex items-center justify-center shrink-0">
            {user.avatarInitials}
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#1C3029] truncate">{user.fullName}</p>
              <p className="text-[11px] text-[#718177] truncate">{formatRoleLabel(user.role)}</p>
            </div>
          )}
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          transition={SF_MOTION.buttonTap}
          onClick={onLogout}
          aria-label={isCollapsed ? 'Sign Out' : undefined}
          title={isCollapsed ? 'Sign Out' : undefined}
          className="w-full min-h-[38px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-[#78865A]/30 bg-[#FFFFFF] text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 text-[#78865A] shrink-0" />
          {!isCollapsed && <span>Sign Out</span>}
        </motion.button>
      </div>
    </div>
  );

  // Primary mobile bottom bar destinations (first 4 destinations + More drawer trigger)
  const primaryMobileTabs = navItems.slice(0, 4);

  return (
    <div className="min-h-screen bg-[#F5F3E9] text-[#1C3029] flex">
      {/* Desktop Collapsible Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarCollapsed ? 76 : 256 }}
        transition={{ duration: 0.22, ease: SF_EASE }}
        className="hidden lg:block shrink-0 sticky top-0 h-screen z-40"
      >
        {renderSidebarContent(sidebarCollapsed, 'desktop')}
        <AnimatePresence>
          {sidebarCollapsed && tooltip && (
            <motion.div
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -4 }}
              transition={SF_MOTION.hover}
              style={{ top: tooltip.top }}
              className="fixed left-[84px] -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#1C3029] text-[#FFFFFF] text-[11px] font-semibold whitespace-nowrap shadow-md pointer-events-none"
            >
              {tooltip.label}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={SF_MOTION.modal}
              className="fixed inset-0 bg-[#1C3029]/40 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.26, ease: SF_EASE }}
              className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl"
            >
              {renderSidebarContent(false, 'mobile')}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
        <header className="sticky top-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#78865A]/20 px-4 sm:px-6 lg:px-8 py-2.5 lg:py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#78865A]/30 text-[#1C3029] hover:bg-[#F5F3E9] transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#718177] truncate">
                <span className="hidden sm:inline truncate">{organizationName}</span>
                <span className="hidden sm:inline" aria-hidden="true">/</span>
                <span className="truncate">{departmentName}</span>
              </div>
              <h1 className="text-sm sm:text-lg font-bold text-[#1C3029] truncate">
                {activeNav?.label || 'Workspace'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={SF_MOTION.buttonTap}
              onClick={onOpenNotifications}
              aria-label={`Notifications (${unreadNotifications} unread)`}
              className="min-h-[44px] lg:min-h-[38px] inline-flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-xl border border-[#78865A]/30 bg-[#FFFFFF] text-xs font-semibold text-[#1C3029] hover:bg-[#F5F3E9] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-4 h-4 text-[#78865A]" />
              <span className="hidden sm:inline">Notifications</span>
              {unreadNotifications > 0 && (
                <span className="font-mono-tabular px-1.5 py-0.5 rounded-md bg-[#073B30] text-[#FFFFFF] text-[10px]">
                  {unreadNotifications}
                </span>
              )}
            </motion.button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={SF_MOTION.page}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Mobile Bottom Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFFFF] border-t border-[#78865A]/20 px-1 py-1 flex items-center justify-around shadow-sm"
        >
          {primaryMobileTabs.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`min-h-[44px] flex-1 flex flex-col items-center justify-center py-1 px-1 rounded-xl text-[10px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#073B30]' : 'text-[#718177] hover:text-[#1C3029]'
                }`}
              >
                <span className={`px-2 py-0.5 rounded-lg transition-colors ${active ? 'bg-[#DDF2E8]' : ''}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <span className="truncate max-w-[72px] mt-0.5">
                  {item.mobileLabel || item.label}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="min-h-[44px] flex-1 flex flex-col items-center justify-center py-1 px-1 rounded-xl text-[10px] font-semibold text-[#718177] hover:text-[#1C3029] transition-colors cursor-pointer"
          >
            <span className="px-2 py-0.5 rounded-lg">
              <Menu className="w-4 h-4" />
            </span>
            <span className="truncate max-w-[72px] mt-0.5">More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
