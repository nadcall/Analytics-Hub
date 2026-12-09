import React from 'react';
import { motion } from 'motion/react';
import {
  Table2,
  BarChart3,
  Terminal,
  MessageSquareQuote,
  FileText,
  ShieldCheck,
  Sun,
  Moon,
  Globe,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Home,
  HelpCircle,
} from 'lucide-react';
import { Language, ProjectType, ThemeMode, UserProfile, WorkspaceModule } from '../types/project';
import { t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';
import { DeveloperSupportLink } from './Common/DeveloperSupportLink';

interface Props {
  lang: Language;
  theme: ThemeMode;
  user: UserProfile;
  projectType: ProjectType;
  activeModule: WorkspaceModule;
  collapsed: boolean;
  mobileOpen: boolean;
  onSelectModule: (m: WorkspaceModule) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onBackToHub: () => void;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onOpenPrivacyModal: () => void;
  onOpenTutorial: () => void;
  onSignOut: () => void;
}

export const Sidebar: React.FC<Props> = ({
  lang,
  theme,
  user,
  projectType,
  activeModule,
  collapsed,
  mobileOpen,
  onSelectModule,
  onToggleCollapse,
  onCloseMobile,
  onBackToHub,
  onToggleLang,
  onToggleTheme,
  onOpenPrivacyModal,
  onOpenTutorial,
  onSignOut,
}) => {
  const allNavItems: {
    id: WorkspaceModule;
    label: string;
    icon: React.ReactNode;
    allowedIn: ProjectType[];
  }[] = [
    {
      id: 'data',
      label: lang === 'id' ? 'Data Editor' : 'Data Editor',
      icon: <Table2 className="w-4 h-4 shrink-0" />,
      allowedIn: ['quantitative', 'mixed'],
    },
    {
      id: 'stats',
      label: lang === 'id' ? 'Uji Statistik' : 'Statistical Tests',
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
      allowedIn: ['quantitative', 'mixed'],
    },
    {
      id: 'qualitative',
      label: lang === 'id' ? 'Wawancara & Dokumen' : 'Interviews & Docs',
      icon: <MessageSquareQuote className="w-4 h-4 shrink-0" />,
      allowedIn: ['qualitative', 'mixed'],
    },
    {
      id: 'console',
      label: t(lang, 'navConsole'),
      icon: <Terminal className="w-4 h-4 shrink-0" />,
      allowedIn: ['quantitative', 'mixed'],
    },
    {
      id: 'report',
      label: lang === 'id' ? 'Laporan Penelitian' : 'Research Report',
      icon: <FileText className="w-4 h-4 shrink-0" />,
      allowedIn: ['qualitative', 'quantitative', 'mixed'],
    },
  ];

  const navItems = allNavItems.filter((item) => item.allowedIn.includes(projectType));

  const projectModeTitle =
    projectType === 'qualitative'
      ? lang === 'id'
        ? 'Fokus: Riset Kualitatif'
        : 'Focus: Qualitative'
      : projectType === 'quantitative'
        ? lang === 'id'
          ? 'Fokus: Riset Kuantitatif'
          : 'Focus: Quantitative'
        : lang === 'id'
          ? 'Fokus: Mixed Methods'
          : 'Focus: Mixed Methods';

  const content = (
    <aside
      aria-label="Navigasi Workspace"
      className={`h-full flex flex-col justify-between bg-white dark:bg-slate-900 border-r border-stone-200 dark:border-slate-800 transition-[width] duration-200 ${
        collapsed ? 'w-[68px]' : 'w-[236px]'
      }`}
    >
      <div>
        {/* Brand row */}
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-stone-200 dark:border-slate-800">
          {!collapsed ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <img src="/icon.svg" alt="AnalyticsHub" className="w-7 h-7 rounded-md shrink-0" />
              <div className="min-w-0">
                <div className="font-display text-sm font-bold tracking-tight truncate">
                  {t(lang, 'brandName')}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {t(lang, 'brandSub')}
                </div>
              </div>
            </div>
          ) : (
            <img src="/icon.svg" alt="AnalyticsHub" className="w-7 h-7 rounded-md mx-auto" />
          )}

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
            className="hidden lg:inline-flex p-1.5 rounded-md text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Back to hub */}
        <div className="px-2.5 pt-3">
          <motion.button
            type="button"
            whileHover={{ x: 2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              onBackToHub();
              onCloseMobile();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
            title={t(lang, 'backToHub')}
          >
            <Home className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="truncate">{t(lang, 'backToHub')}</span>}
          </motion.button>
        </div>

        {/* Workspace modules (strictly filtered by methodology) */}
        <nav data-tour="ws-sidebar-nav" className="px-2.5 mt-3 space-y-1">
          {!collapsed && (
            <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#0F766E] dark:text-teal-400">
              {projectModeTitle}
            </div>
          )}
          {navItems.map((item) => {
            const active = activeModule === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                data-tour={`ws-nav-${item.id}`}
                whileHover={{ x: active ? 0 : 2 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => {
                  onSelectModule(item.id);
                  onCloseMobile();
                }}
                title={item.label}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebarActivePill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-[#0F766E]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                  {item.icon}
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
              </motion.button>
            );
          })}
        </nav>
      </div>

      {/* Bottom local trust & controls */}
      <div className="p-2.5 border-t border-stone-200 dark:border-slate-800 space-y-2">
        {!collapsed && (
          <div className="px-1">
            <PWAInstallButton lang={lang} />
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onOpenTutorial();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
          title={lang === 'id' ? 'Onboarding Tutorial' : 'Onboarding Tutorial'}
        >
          <HelpCircle className="w-4 h-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
          {!collapsed && (
            <span className="truncate">
              {lang === 'id' ? 'Onboarding Tutorial' : 'Onboarding Tutorial'}
            </span>
          )}
        </button>

        <DeveloperSupportLink
          lang={lang}
          variant="sidebar"
          collapsed={collapsed}
          onAfterClick={onCloseMobile}
        />

        <button
          type="button"
          onClick={onOpenPrivacyModal}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[#0F766E] dark:text-teal-400 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
          title={t(lang, 'localBadgeDesc')}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">{t(lang, 'localBadge')}</span>}
        </button>

        <div className={`flex items-center gap-1.5 ${collapsed ? 'flex-col' : ''}`}>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {!collapsed && <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>}
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            aria-label="Ganti bahasa"
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <Globe className="w-3.5 h-3.5" />
            {!collapsed && <span>{lang.toUpperCase()}</span>}
          </button>
        </div>

        <div className="pt-1 flex items-center justify-between gap-2 px-1.5">
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate text-slate-800 dark:text-slate-200">
                nothing. by nad
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.email && user.email !== 'lokal@analyticshub.nad'
                  ? user.email
                  : lang === 'id'
                    ? 'Ruang Riset Lokal'
                    : 'Local Workspace'}
              </div>
            </div>
          )}
          <motion.button
            type="button"
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            onClick={onSignOut}
            aria-label={t(lang, 'signOut')}
            title={t(lang, 'signOut')}
            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </motion.button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full shrink-0 print:hidden">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex print:hidden">
          <div className="fixed inset-0 bg-slate-950/50" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
