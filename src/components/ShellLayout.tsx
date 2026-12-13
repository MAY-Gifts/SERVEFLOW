import React, { useState } from 'react';
import { Bell, LogOut, Menu, X } from 'lucide-react';
import { ServeFlowMark } from './AuthViews';
import type { RoleCode, UserProfile } from '../types';

export interface NavItem {
  id: string;
  label: string;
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

  const activeNav = navItems.find((n) => n.id === activeTab);

  const handleNavClick = (id: string) => {
    onSelectTab(id);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#FFFDF5] border-r border-[#A8B28B]/35">
      <div className="px-5 py-5 border-b border-[#A8B28B]/25 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <ServeFlowMark size="sm" />
          <div className="min-w-0">
            <p className="text-base font-extrabold tracking-tight text-[#292D25] leading-none truncate">
              ServeFlow
            </p>
            <p className="text-[11px] font-medium text-[#657442] mt-1 truncate">
              {departmentName}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-[#292D25]/70 hover:bg-[#F7F5E9]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#354629] text-[#FFFDF5]'
                  : 'text-[#292D25]/80 hover:bg-[#F7F5E9] hover:text-[#292D25]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#FFFDF5]' : 'text-[#657442]'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`text-xs font-mono-tabular px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-[#657442] text-[#FFFDF5]' : 'bg-[#F7F5E9] text-[#354629]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#A8B28B]/25 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-[#657442] text-[#FFFDF5] text-xs font-bold flex items-center justify-center shrink-0">
            {user.avatarInitials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#292D25] truncate">{user.fullName}</p>
            <p className="text-[11px] text-[#292D25]/65 truncate">{formatRoleLabel(user.role)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-[#A8B28B]/45 text-xs font-semibold text-[#292D25] hover:bg-[#F7F5E9] transition-colors"
        >
          <LogOut className="w-3.5 h-3.5 text-[#657442]" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F5E9] text-[#292D25] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#292D25]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-[#FFFDF5]/95 backdrop-blur-sm border-b border-[#A8B28B]/35 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-xl border border-[#A8B28B]/40 text-[#292D25] hover:bg-[#F7F5E9]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#292D25]/60 truncate">
                <span className="truncate">{organizationName}</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{departmentName}</span>
              </div>
              <h1 className="text-base sm:text-lg font-bold text-[#292D25] truncate">
                {activeNav?.label || 'Workspace'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications (${unreadNotifications} unread)`}
              className="relative inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-[#A8B28B]/45 bg-white text-xs font-semibold text-[#292D25] hover:bg-[#F7F5E9] transition-colors whitespace-nowrap"
            >
              <Bell className="w-4 h-4 text-[#657442]" />
              <span className="hidden sm:inline">Notifications</span>
              {unreadNotifications > 0 && (
                <span className="font-mono-tabular px-1.5 py-0.5 rounded-md bg-[#354629] text-[#FFFDF5] text-[11px]">
                  {unreadNotifications}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
