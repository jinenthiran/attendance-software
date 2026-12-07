import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  LayoutDashboard,
  FileCheck2,
  Building2,
  MapPin,
  FileSpreadsheet,
  FolderArchive,
  History,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  FileSearch,
  Box,
  X,
} from 'lucide-react';
import { NavSection } from '../types/attendance';
import { SharpLogo } from './SharpLogo';

interface SidebarProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  companyLogoUrl?: string;
}

interface NavGroup {
  label: string;
  items: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'WORKSPACE',
    items: [
      { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
      { id: 'prepare', label: 'Prepare Attendance', icon: FileCheck2 },
      { id: 'reports', label: 'Generated Reports', icon: FolderArchive },
    ],
  },
  {
    label: 'MANAGEMENT',
    items: [
      { id: 'directory', label: 'Customers', icon: Building2 },
      { id: 'locations', label: 'Locations', icon: MapPin },
      { id: 'templates', label: 'Templates', icon: FileSpreadsheet },
      { id: 'site3d', label: '3D Site View', icon: Box },
    ],
  },
  {
    label: 'INTELLIGENCE',
    items: [
      { id: 'analyzer', label: 'AI Analyzer', icon: FileSearch },
      { id: 'history', label: 'Processing History', icon: History },
    ],
  },
  {
    label: 'SYSTEM',
    items: [{ id: 'settings', label: 'Settings', icon: Settings }],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onNavigate,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  companyLogoUrl,
}) => {
  const renderNavContent = (isCollapsed: boolean, isMobile = false) => (
    <div className="flex flex-col h-full bg-[#071426] text-white select-none border-r border-[#162C4D]/80">
      {/* Brand Lockup */}
      <div
        className={`px-3.5 py-4 border-b border-white/10 flex items-center ${
          isCollapsed ? 'justify-center' : 'justify-between gap-2'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <SharpLogo size="md" customLogoUrl={companyLogoUrl} />
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="text-[13px] font-bold tracking-[0.06em] text-white whitespace-nowrap leading-tight">
                SHARP
              </p>
              <p className="text-[10px] font-medium tracking-[0.08em] text-[#8FA5C4] whitespace-nowrap mt-0.5">
                ATTENDANCE SOFTWARE
              </p>
            </div>
          )}
        </div>

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-[#DCE3EC] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          !isCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse navigation"
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[#8FA5C4] hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      {isCollapsed && !isMobile && (
        <div className="px-2 pt-3 flex justify-center">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand navigation"
            className="p-2 rounded-lg text-[#8FA5C4] hover:text-white hover:bg-white/10 transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Groups */}
      <nav
        aria-label="Primary Navigation"
        className="flex-1 px-3 py-4 space-y-5 overflow-y-auto"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!isCollapsed && (
              <p className="px-3 mb-2 text-[10.5px] font-semibold tracking-[0.12em] text-[#6E86A8]">
                {group.label}
              </p>
            )}
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      onCloseMobile();
                    }}
                    title={isCollapsed ? item.label : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    className={`group relative w-full flex items-center ${
                      isCollapsed ? 'justify-center px-2.5' : 'gap-3 px-3.5'
                    } py-2.5 rounded-xl text-[13.5px] font-medium transition-colors duration-150 text-left ${
                      isActive
                        ? 'text-white'
                        : 'text-[#B8C7DC] hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={isMobile ? 'sidebarActiveNavMobile' : 'sidebarActiveNav'}
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#164B91] to-[#1D5EB3] border border-[#3478F6]/45 shadow-sm"
                        aria-hidden="true"
                      />
                    )}
                    <Icon
                      className={`relative z-10 w-4 h-4 shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                        isActive ? 'text-[#00B887]' : 'text-[#7F97B8] group-hover:text-white'
                      }`}
                    />
                    {!isCollapsed && (
                      <span className="relative z-10 truncate">{item.label}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Company Footer */}
      <div
        className={`px-4 py-4 border-t border-white/10 bg-[#050F1E]/70 ${
          isCollapsed ? 'text-center' : ''
        }`}
      >
        {isCollapsed ? (
          <p
            className="text-[10px] font-bold tracking-wider text-[#8FA5C4]"
            title="SHARP PEST CONTROL SERVICES"
          >
            SPC
          </p>
        ) : (
          <>
            <p className="text-[11px] font-bold tracking-[0.06em] text-white truncate">
              SHARP PEST CONTROL SERVICES
            </p>
            <p className="text-[10.5px] text-[#7F97B8] mt-0.5 truncate">
              Intelligence in Every Entry
            </p>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 min-h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[272px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderNavContent(collapsed, false)}</div>
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-[#071426]/70 backdrop-blur-[2px]"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: -288 }}
              animate={{ x: 0 }}
              exit={{ x: -288 }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl"
            >
              {renderNavContent(false, true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
