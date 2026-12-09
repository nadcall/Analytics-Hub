import React from 'react';
import { ExternalLink, MessageSquare } from 'lucide-react';
import { Language } from '../../types/project';

export const DEVELOPER_SUPPORT_URL = 'https://isnothing.pages.dev';

interface Props {
  lang: Language;
  variant?: 'topbar' | 'sidebar' | 'menu' | 'footer' | 'welcome';
  collapsed?: boolean;
  onAfterClick?: () => void;
  className?: string;
}

export const DeveloperSupportLink: React.FC<Props> = ({
  lang,
  variant = 'topbar',
  collapsed = false,
  onAfterClick,
  className = '',
}) => {
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (window.electronAPI?.openExternal) {
      e.preventDefault();
      void window.electronAPI.openExternal(DEVELOPER_SUPPORT_URL);
    }
    onAfterClick?.();
  };

  const label =
    lang === 'id' ? 'Kritik, Saran & Kontak Dev' : 'Feedback & Contact Dev';
  const shortLabel = lang === 'id' ? 'Kritik & Saran' : 'Feedback';

  if (variant === 'welcome') {
    return (
      <a
        href={DEVELOPER_SUPPORT_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        title={
          lang === 'id'
            ? 'Tanya, kritik, saran fitur atau hubungi developer di isnothing.pages.dev'
            : 'Questions, feedback, or contact developer at isnothing.pages.dev'
        }
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white border border-white/25 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 ${className}`}
      >
        <MessageSquare className="w-3.5 h-3.5 text-teal-300" />
        <span className="hidden sm:inline">{shortLabel}</span>
        <ExternalLink className="w-3 h-3 opacity-70" />
      </a>
    );
  }

  if (variant === 'sidebar') {
    return (
      <a
        href={DEVELOPER_SUPPORT_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        title={`${label} (isnothing.pages.dev)`}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors ${className}`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <MessageSquare className="w-4 h-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
          {!collapsed && <span className="truncate">{shortLabel}</span>}
        </span>
        {!collapsed && <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />}
      </a>
    );
  }

  if (variant === 'menu') {
    return (
      <a
        href={DEVELOPER_SUPPORT_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 hover:bg-stone-100 dark:hover:bg-slate-800 ${className}`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <MessageSquare className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
      </a>
    );
  }

  if (variant === 'footer') {
    return (
      <a
        href={DEVELOPER_SUPPORT_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        className={`inline-flex items-center gap-1.5 font-medium text-[#0F766E] dark:text-teal-400 hover:underline ${className}`}
      >
        <MessageSquare className="w-3.5 h-3.5 shrink-0" />
        <span>
          {lang === 'id'
            ? 'Tanya, kritik & saran fitur → isnothing.pages.dev'
            : 'Questions & feedback → isnothing.pages.dev'}
        </span>
        <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
      </a>
    );
  }

  return (
    <a
      href={DEVELOPER_SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleClick}
      title={
        lang === 'id'
          ? 'Tanya, kritik, saran fitur, atau hubungi developer (isnothing.pages.dev)'
          : 'Questions, feature requests, or contact developer (isnothing.pages.dev)'
      }
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 ${className}`}
    >
      <MessageSquare className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
      <span className="hidden sm:inline">{shortLabel}</span>
      <ExternalLink className="w-3 h-3 opacity-60 hidden sm:inline" />
    </a>
  );
};
