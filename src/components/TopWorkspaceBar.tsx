import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Menu,
  Save,
  SaveAll,
  Lock,
  Archive,
  Undo2,
  Redo2,
  CheckCircle2,
  MoreHorizontal,
  HelpCircle,
} from 'lucide-react';
import { InterfaceStyle, Language, WorkspaceModule } from '../types/project';
import { t } from '../i18n/translations';
import { DeveloperSupportLink } from './Common/DeveloperSupportLink';

interface Props {
  lang: Language;
  projectName: string;
  activeModule: WorkspaceModule;
  isEncrypted: boolean;
  hasFileHandle: boolean;
  fileName?: string;
  isDirtyNad: boolean;
  lastLocalSavedAt: string | null;
  interfaceStyle: InterfaceStyle;
  canUndo: boolean;
  canRedo: boolean;
  onOpenMobileMenu: () => void;
  onChangeInterfaceStyle: (style: InterfaceStyle) => void;
  onSaveNad: () => void;
  onSaveNadAs: () => void;
  onExportZip: () => void;
  onOpenEncryptModal: () => void;
  onOpenTutorial: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const TopWorkspaceBar: React.FC<Props> = ({
  lang,
  projectName,
  activeModule,
  isEncrypted,
  hasFileHandle,
  fileName,
  isDirtyNad,
  lastLocalSavedAt,
  interfaceStyle,
  canUndo,
  canRedo,
  onOpenMobileMenu,
  onChangeInterfaceStyle,
  onSaveNad,
  onSaveNadAs,
  onExportZip,
  onOpenEncryptModal,
  onOpenTutorial,
  onUndo,
  onRedo,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);

  const styles: { id: InterfaceStyle; label: string }[] = [
    { id: 'unified', label: lang === 'id' ? 'Terpadu' : 'Unified' },
    { id: 'spss', label: 'SPSS' },
    { id: 'jasp', label: 'JASP' },
    { id: 'stata', label: 'Stata' },
    { id: 'r', label: 'R' },
  ];

  const showStyleSwitcher = activeModule === 'data' || activeModule === 'console';

  const moduleQuietLabel =
    activeModule === 'qualitative'
      ? lang === 'id'
        ? 'Wawancara & Dokumen'
        : 'Interviews & Documents'
      : activeModule === 'stats'
        ? lang === 'id'
          ? 'Uji Statistik Lengkap'
          : 'Statistical Analysis'
        : activeModule === 'report'
          ? lang === 'id'
            ? 'Penyusun Laporan Penelitian'
            : 'Research Report Builder'
          : 'nothing. by nad';

  return (
    <header className="relative z-30 bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 px-3 sm:px-5 h-14 shrink-0 flex items-center justify-between gap-3 print:hidden">
      {/* Left: Hamburger + Project Title + Concise Local Save Status */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Buka menu sidebar"
          className="lg:hidden p-2 rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
        >
          <Menu className="w-4 h-4" />
        </button>

        <img src="/nad-file-icon.svg" alt="" className="w-5 h-6 shrink-0 hidden sm:block" />

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate max-w-[160px] sm:max-w-[240px]">
              {projectName}
            </h1>
            {isEncrypted && (
              <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="w-3 h-3 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <span className="truncate">
              {hasFileHandle && !isDirtyNad
                ? `${fileName ?? '.nad'} · ${t(lang, 'syncedNad')}`
                : `${t(lang, 'savedLocally')}${lastLocalSavedAt ? ` · ${lastLocalSavedAt}` : ''}`}
            </span>
          </div>
        </div>
      </div>

      {/* Center: Interface Switcher (Quantitative Data/Console ONLY) or Quiet Label */}
      {showStyleSwitcher ? (
        <div
          role="group"
          data-tour="ws-style-switcher"
          aria-label={lang === 'id' ? 'Gaya antarmuka' : 'Interface style'}
          className="hidden md:flex items-center gap-0.5 p-1 rounded-lg bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700"
        >
          {styles.map((s) => {
            const active = interfaceStyle === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onChangeInterfaceStyle(s.id)}
                className={`relative px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-[#0F766E] dark:text-teal-400'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="interfaceStylePill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-md bg-white dark:bg-slate-900 shadow-xs"
                  />
                )}
                <span className="relative z-10">{s.label}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-[#0F766E] dark:text-teal-300">{moduleQuietLabel}</span>
          <span aria-hidden="true">·</span>
          <span>nothing. by nad</span>
        </div>
      )}

      {/* Right: Clean, Airy File Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {(activeModule === 'data' || activeModule === 'console') && (
          <div className="hidden sm:flex items-center border border-stone-200 dark:border-slate-700 rounded-lg overflow-hidden mr-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label={t(lang, 'undo')}
              title={`${t(lang, 'undo')} (Ctrl+Z)`}
              className="p-1.5 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-35"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <div className="w-px h-4 bg-stone-200 dark:bg-slate-700" />
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label={t(lang, 'redo')}
              title={`${t(lang, 'redo')} (Ctrl+Y)`}
              className="p-1.5 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-35"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <motion.button
          type="button"
          data-testid="btn-open-tutorial"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.97 }}
          onClick={onOpenTutorial}
          title={lang === 'id' ? 'Mulai Onboarding Interaktif' : 'Start Interactive Onboarding'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
        >
          <HelpCircle className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
          <span className="hidden sm:inline">Onboarding</span>
        </motion.button>

        <motion.button
          type="button"
          data-tour="ws-save-nad"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.97 }}
          onClick={onSaveNad}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap shrink-0 transition-colors"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{t(lang, 'saveNad')} (.nad)</span>
        </motion.button>

        {/* Compact Overflow Menu for Save As / Encrypt / ZIP Backup */}
        <div className="relative" data-tour="ws-more-menu">
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-label={lang === 'id' ? 'Opsi file lainnya' : 'More file options'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          <AnimatePresence>
            {moreOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} />
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.97 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 top-full mt-1.5 w-52 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1.5 z-40 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onSaveNadAs();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <SaveAll className="w-3.5 h-3.5 text-slate-500" />
                    <span>{t(lang, 'saveNadAs')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenEncryptModal();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-2.5">
                      <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{t(lang, 'encryptProject')}</span>
                    </span>
                    {isEncrypted && (
                      <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        Aktif
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onExportZip();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <Archive className="w-3.5 h-3.5 text-slate-500" />
                    <span>{t(lang, 'exportZip')}</span>
                  </button>
                  <div className="my-1 border-t border-stone-200 dark:border-slate-800" />
                  <DeveloperSupportLink
                    lang={lang}
                    variant="menu"
                    onAfterClick={() => setMoreOpen(false)}
                  />
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
};
