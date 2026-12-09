/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig, AnimatePresence, motion } from 'motion/react';
import {
  DataRow,
  InterfaceStyle,
  Language,
  NadProject,
  ProjectSummary,
  ProjectType,
  QualitativeWorkspaceData,
  ReportDocument,
  SavedAnalysisRecord,
  ThemeMode,
  UserProfile,
  VariableMeta,
  WorkspaceModule,
} from './types/project';
import {
  clearActiveSession,
  deleteProjectFromIndexedDB,
  getActiveSession,
  getFileHandleForProject,
  listRecentProjects,
  loadProjectFromIndexedDB,
  saveFileHandleForProject,
  saveProjectToIndexedDB,
  signInLocalGuest,
} from './db/localDb';
import {
  CURRENT_NAD_FORMAT_VERSION,
  packNadFile,
  packPlainZipBackup,
  unpackNadFile,
  unpackPlainZipBackup,
} from './utils/nadFormat';
import {
  openFileWithPickerOrFallback,
  saveNadWithPickerOrFallback,
  triggerBlobDownload,
  writeBytesToFileHandle,
} from './utils/fileSystem';
import { WelcomeScreen } from './components/WelcomeScreen';
import { ProjectHub } from './components/ProjectHub';
import { Sidebar } from './components/Sidebar';
import { TopWorkspaceBar } from './components/TopWorkspaceBar';
import { DataEditorWorkspace } from './components/DataEditor/DataEditorWorkspace';
import { UnifiedStatsWorkbench } from './components/Stats/UnifiedStatsWorkbench';
import { QualitativeWorkspace } from './components/Qualitative/QualitativeWorkspace';
import { ReportWorkspace } from './components/Report/ReportWorkspace';
import { ModulePlaceholder } from './components/ModulePlaceholder';
import { LocalPrivacyModal } from './components/LocalPrivacyModal';
import { OnboardingTour } from './components/OnboardingTour';
import { NadPasswordModal } from './components/NadPasswordModal';
import { OfflineIndicator } from './components/OfflineIndicator';

interface DatasetSnapshot {
  variables: VariableMeta[];
  rows: DataRow[];
}

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('analyticshub_lang');
    return saved === 'en' ? 'en' : 'id';
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('analyticshub_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<NadProject | null>(null);

  // Undo/redo stacks for active project dataset
  const [past, setPast] = useState<DatasetSnapshot[]>([]);
  const [future, setFuture] = useState<DatasetSnapshot[]>([]);

  const [activeModule, setActiveModule] = useState<WorkspaceModule>('data');
  const [interfaceStyle, setInterfaceStyle] = useState<InterfaceStyle>('unified');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // .nad File Handle & encryption state
  const [activeFileHandle, setActiveFileHandle] = useState<FileSystemFileHandle | null>(null);
  const [activeDesktopPath, setActiveDesktopPath] = useState<string | null>(null);
  const [activeFileName, setActiveFileName] = useState<string | undefined>(undefined);
  const [activePassword, setActivePassword] = useState<string>('');
  const [isDirtyNad, setIsDirtyNad] = useState(false);
  const [lastLocalSavedAt, setLastLocalSavedAt] = useState<string | null>(null);

  // Modals & toast
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showTutorialModal, setShowTutorialModal] = useState(false);
  const [showEncryptModal, setShowEncryptModal] = useState(false);
  const [pendingDecrypt, setPendingDecrypt] = useState<{
    bytes: Uint8Array;
    fileName: string;
    handle?: FileSystemFileHandle;
    filePath?: string;
    projectName: string;
    error?: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  // Sync theme to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('analyticshub_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('analyticshub_lang', lang);
  }, [lang]);

  // Auto-run interactive Spotlight Onboarding once on Dashboard and once on Workspace (never on WelcomeScreen)
  const hasAutoShownHubRef = useRef(false);
  const hasAutoShownWsRef = useRef(false);
  const currentTourScreen: 'hub' | 'workspace' | null =
    !booting && user ? (activeProject ? 'workspace' : 'hub') : null;

  useEffect(() => {
    if (!currentTourScreen) return;
    if (currentTourScreen === 'hub' && !hasAutoShownHubRef.current) {
      hasAutoShownHubRef.current = true;
      try {
        if (localStorage.getItem('analyticshub_hub_tour_done') !== '1') {
          const timer = window.setTimeout(() => setShowTutorialModal(true), 280);
          return () => window.clearTimeout(timer);
        }
      } catch {
        // Ignore storage errors
      }
    } else if (currentTourScreen === 'workspace' && !hasAutoShownWsRef.current) {
      hasAutoShownWsRef.current = true;
      try {
        if (localStorage.getItem('analyticshub_ws_tour_done') !== '1') {
          const timer = window.setTimeout(() => setShowTutorialModal(true), 320);
          return () => window.clearTimeout(timer);
        }
      } catch {
        // Ignore storage errors
      }
    }
  }, [currentTourScreen]);

  const handleCloseTutorial = useCallback(
    (dontShowAgain?: boolean) => {
      if (dontShowAgain && currentTourScreen) {
        try {
          const key =
            currentTourScreen === 'hub'
              ? 'analyticshub_hub_tour_done'
              : 'analyticshub_ws_tour_done';
          localStorage.setItem(key, '1');
        } catch {
          // Ignore storage errors
        }
      }
      setShowTutorialModal(false);
    },
    [currentTourScreen]
  );

  const refreshRecentProjects = useCallback(async () => {
    const list = await listRecentProjects();
    setRecentProjects(list);
  }, []);

  // Boot session
  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const params = new URLSearchParams(window.location.search);
        const autostart = params.get('autostart') === '1';

        let active = await getActiveSession();
        if (!active && autostart) {
          active = await signInLocalGuest();
        }
        if (mounted) {
          setUser(active);
          await refreshRecentProjects();
        }
      } finally {
        if (mounted) setBooting(false);
      }
    }
    init();
    return () => {
      mounted = false;
    };
  }, [refreshRecentProjects]);

  const openParsedProject = useCallback(
    async (
      project: NadProject,
      handle?: FileSystemFileHandle,
      fileName?: string,
      password = '',
      desktopPath?: string
    ) => {
      const existingSession = await getActiveSession();
      if (!existingSession) {
        const guest = await signInLocalGuest();
        setUser(guest);
      } else {
        setUser((prev) => prev ?? existingSession);
      }
      await saveProjectToIndexedDB(project);
      if (handle) {
        await saveFileHandleForProject(project.manifest.projectId, handle);
      }
      await refreshRecentProjects();
      setActiveProject(project);
      setPast([]);
      setFuture([]);
      setActiveModule(project.manifest.projectType === 'qualitative' ? 'qualitative' : 'data');
      setActiveFileHandle(handle ?? null);
      setActiveDesktopPath(desktopPath ?? null);
      setActiveFileName(fileName ?? handle?.name);
      setActivePassword(password);
      setIsDirtyNad(false);
      setLastLocalSavedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
    },
    [refreshRecentProjects]
  );

  // Desktop Electron .nad file association & double-click handler
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    const handleDesktopNad = async (payload: {
      filePath: string;
      fileName: string;
      bytes: Uint8Array;
    }) => {
      try {
        const bytes = new Uint8Array(payload.bytes);
        const res = await unpackNadFile(bytes);
        if (res.status === 'needs_password') {
          setPendingDecrypt({
            bytes,
            fileName: payload.fileName,
            filePath: payload.filePath,
            projectName: res.manifest.name,
          });
        } else {
          await openParsedProject(res.project, undefined, payload.fileName, '', payload.filePath);
          showToast(
            lang === 'id' ? `Berhasil membuka ${payload.fileName}` : `Opened ${payload.fileName}`
          );
        }
      } catch (err) {
        showToast((err as Error).message);
      }
    };

    api.consumePendingNadFile().then((pending) => {
      if (pending) void handleDesktopNad(pending);
    });

    return api.onOpenNadFile((payload) => {
      void handleDesktopNad(payload);
    });
  }, [lang, openParsedProject, showToast]);

  // Register PWA File Handler launchQueue for double-clicking .nad files
  useEffect(() => {
    const w = window as Window & {
      launchQueue?: {
        setConsumer: (
          cb: (launchParams: { files?: FileSystemFileHandle[] }) => void
        ) => void;
      };
    };
    if (!w.launchQueue) return;

    w.launchQueue.setConsumer(async (launchParams) => {
      const handle = launchParams.files?.[0];
      if (!handle) return;
      try {
        const file = await handle.getFile();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const res = await unpackNadFile(bytes);
        if (res.status === 'needs_password') {
          setPendingDecrypt({
            bytes,
            fileName: file.name,
            handle,
            projectName: res.manifest.name,
          });
        } else {
          await openParsedProject(res.project, handle, file.name);
        }
      } catch (err) {
        showToast((err as Error).message);
      }
    });
  }, [openParsedProject, showToast]);

  // Debounced auto-save to IndexedDB whenever activeProject changes
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!activeProject) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(async () => {
      await saveProjectToIndexedDB(activeProject);
      await refreshRecentProjects();
      setLastLocalSavedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
    }, 600);
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [activeProject, refreshRecentProjects]);

  // Auto-sync to linked .nad file handle or desktop path every 2 minutes
  useEffect(() => {
    if (!activeProject || (!activeFileHandle && !activeDesktopPath)) return;
    const interval = setInterval(async () => {
      if (!isDirtyNad) return;
      try {
        const bytes = await packNadFile(activeProject, activePassword || undefined);
        let ok = false;
        if (activeDesktopPath && window.electronAPI) {
          ok = await window.electronAPI.writeFilePath(activeDesktopPath, bytes);
        } else if (activeFileHandle) {
          ok = await writeBytesToFileHandle(activeFileHandle, bytes);
        }
        if (ok) {
          setIsDirtyNad(false);
          showToast(
            lang === 'id'
              ? `Auto-sync ke ${activeFileName ?? '.nad'} berhasil.`
              : `Auto-synced to ${activeFileName ?? '.nad'}.`
          );
        }
      } catch {
        // Silently ignore if handle permission needs manual re-save
      }
    }, 120_000);
    return () => clearInterval(interval);
  }, [activeProject, activeFileHandle, activeDesktopPath, activeFileName, activePassword, isDirtyNad, lang, showToast]);

  const handleUpdateDataset = useCallback(
    (nextVars: VariableMeta[], nextRows: DataRow[]) => {
      setActiveProject((prev) => {
        if (!prev) return prev;
        setPast((p) => [...p.slice(-29), { variables: prev.variables, rows: prev.rows }]);
        setFuture([]);
        return {
          ...prev,
          variables: nextVars,
          rows: nextRows,
        };
      });
      setIsDirtyNad(true);
    },
    []
  );

  const handleUpdateQualitative = useCallback((nextQual: QualitativeWorkspaceData) => {
    setActiveProject((prev) => (prev ? { ...prev, qualitative: nextQual } : prev));
    setIsDirtyNad(true);
  }, []);

  const handleUpdateReports = useCallback((nextReports: ReportDocument[]) => {
    setActiveProject((prev) => (prev ? { ...prev, reports: nextReports } : prev));
    setIsDirtyNad(true);
  }, []);

  const handleSaveAnalysis = useCallback(
    (rec: SavedAnalysisRecord) => {
      setActiveProject((prev) =>
        prev ? { ...prev, analyses: [rec, ...(prev.analyses ?? [])] } : prev
      );
      setIsDirtyNad(true);
      showToast(
        lang === 'id' ? 'Output analisis disimpan ke proyek .nad.' : 'Analysis output saved to .nad.'
      );
    },
    [lang, showToast]
  );

  const handleDeleteSavedAnalysis = useCallback((id: string) => {
    setActiveProject((prev) =>
      prev ? { ...prev, analyses: (prev.analyses ?? []).filter((a) => a.id !== id) } : prev
    );
    setIsDirtyNad(true);
  }, []);

  const handleUndo = useCallback(() => {
    if (!activeProject || past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [{ variables: activeProject.variables, rows: activeProject.rows }, ...f]);
    setActiveProject((prev) =>
      prev ? { ...prev, variables: previous.variables, rows: previous.rows } : prev
    );
    setIsDirtyNad(true);
  }, [activeProject, past]);

  const handleRedo = useCallback(() => {
    if (!activeProject || future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, { variables: activeProject.variables, rows: activeProject.rows }]);
    setActiveProject((prev) =>
      prev ? { ...prev, variables: next.variables, rows: next.rows } : prev
    );
    setIsDirtyNad(true);
  }, [activeProject, future]);

  // Global keyboard shortcuts Ctrl+Z / Ctrl+Y
  useEffect(() => {
    if (!activeProject) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.key.toLowerCase() === 'z' && !isInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key.toLowerCase() === 'y' && !isInput) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProject, handleUndo, handleRedo]);

  // Project Actions
  const handleCreateNewProject = async (
    name: string,
    description: string,
    projectType: ProjectType
  ) => {
    const now = new Date().toISOString();
    const project: NadProject = {
      manifest: {
        formatVersion: CURRENT_NAD_FORMAT_VERSION,
        app: 'AnalyticsHub',
        brand: 'nothing. by nad',
        projectId: `nad_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        projectType,
        name,
        description,
        author: user?.name && user.name !== 'Peneliti Lokal' ? user.name : 'nothing. by nad',
        createdAt: now,
        updatedAt: now,
        encrypted: false,
      },
      variables: [],
      rows: [],
      activeFilter: '',
      analyses: [],
      qualitative: {
        documents: [],
        codes: [],
        quotations: [],
        memos: [],
        relations: [],
        nodePositions: {},
      },
      scripts: [],
      reports: [],
    };
    await openParsedProject(project);
  };

  const handleOpenRecentProject = async (projectId: string) => {
    const proj = await loadProjectFromIndexedDB(projectId);
    if (!proj) {
      showToast(lang === 'id' ? 'Proyek tidak ditemukan.' : 'Project not found.');
      return;
    }
    const handleRec = await getFileHandleForProject(projectId);
    await openParsedProject(proj, handleRec?.handle, handleRec?.fileName);
  };

  const handleDeleteRecentProject = async (projectId: string) => {
    await deleteProjectFromIndexedDB(projectId);
    await refreshRecentProjects();
    showToast(lang === 'id' ? 'Proyek dihapus dari penyimpanan lokal.' : 'Project deleted.');
  };

  const handleOpenNadFile = async () => {
    const picked = await openFileWithPickerOrFallback(['.nad']);
    if (!picked) return;
    try {
      const res = await unpackNadFile(picked.bytes);
      if (res.status === 'needs_password') {
        setPendingDecrypt({
          bytes: picked.bytes,
          fileName: picked.fileName,
          handle: picked.handle,
          filePath: picked.filePath,
          projectName: res.manifest.name,
        });
      } else {
        await openParsedProject(res.project, picked.handle, picked.fileName, '', picked.filePath);
        showToast(
          lang === 'id' ? `Berhasil membuka ${picked.fileName}` : `Opened ${picked.fileName}`
        );
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDecryptConfirm = async (password: string) => {
    if (!pendingDecrypt) return;
    try {
      const res = await unpackNadFile(pendingDecrypt.bytes, password);
      if (res.status === 'ok') {
        const { handle, fileName, filePath } = pendingDecrypt;
        setPendingDecrypt(null);
        await openParsedProject(res.project, handle, fileName, password, filePath);
        showToast(lang === 'id' ? `Proyek "${fileName}" dibuka.` : `Unlocked "${fileName}".`);
      }
    } catch (err) {
      setPendingDecrypt((prev) => (prev ? { ...prev, error: (err as Error).message } : null));
    }
  };

  const handleSaveNadAs = async () => {
    if (!activeProject) return;
    try {
      const bytes = await packNadFile(activeProject, activePassword || undefined);
      const safeName = activeProject.manifest.name.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'proyek';
      const res = await saveNadWithPickerOrFallback(bytes, `${safeName}.nad`);
      if (res.saved) {
        if (res.handle) {
          setActiveFileHandle(res.handle);
          setActiveDesktopPath(null);
          setActiveFileName(res.handle.name);
          await saveFileHandleForProject(activeProject.manifest.projectId, res.handle);
        } else if (res.filePath) {
          setActiveDesktopPath(res.filePath);
          setActiveFileHandle(null);
          setActiveFileName(res.fileName ?? `${safeName}.nad`);
        }
        setIsDirtyNad(false);
        showToast(
          res.usedFallback
            ? lang === 'id'
              ? `File ${safeName}.nad diunduh ke komputer Anda.`
              : `Downloaded ${safeName}.nad.`
            : lang === 'id'
              ? `Tersimpan ke ${res.fileName ?? res.handle?.name ?? safeName}.nad.`
              : `Saved to ${res.fileName ?? res.handle?.name ?? safeName}.nad.`
        );
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSaveNad = async () => {
    if (!activeProject) return;
    if (!activeFileHandle && !activeDesktopPath) {
      await handleSaveNadAs();
      return;
    }
    try {
      const bytes = await packNadFile(activeProject, activePassword || undefined);
      let ok = false;
      if (activeDesktopPath && window.electronAPI) {
        ok = await window.electronAPI.writeFilePath(activeDesktopPath, bytes);
      } else if (activeFileHandle) {
        ok = await writeBytesToFileHandle(activeFileHandle, bytes);
      }
      if (ok) {
        setIsDirtyNad(false);
        showToast(
          lang === 'id'
            ? `Disimpan ke ${activeFileName ?? '.nad'}.`
            : `Saved to ${activeFileName ?? '.nad'}.`
        );
      } else {
        await handleSaveNadAs();
      }
    } catch {
      await handleSaveNadAs();
    }
  };

  const handleExportZip = async () => {
    if (!activeProject) return;
    const bytes = await packPlainZipBackup(activeProject);
    const safeName = activeProject.manifest.name.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'backup';
    triggerBlobDownload(bytes, `${safeName}_backup.zip`, 'application/zip');
    showToast(lang === 'id' ? 'Backup .zip berhasil diunduh.' : 'ZIP backup downloaded.');
  };

  const handleRestoreZip = async () => {
    const picked = await openFileWithPickerOrFallback(['.zip']);
    if (!picked) return;
    try {
      const proj = await unpackPlainZipBackup(picked.bytes);
      await openParsedProject(proj);
      showToast(lang === 'id' ? 'Backup .zip berhasil dipulihkan.' : 'ZIP backup restored.');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FBFBF9] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
        <img src="/icon.svg" alt="AnalyticsHub" className="w-12 h-12 rounded-xl mb-4" />
        <div className="font-display text-lg font-bold">AnalyticsHub</div>
        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">nothing. by nad</div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        {!user ? (
          <motion.div
            key="screen-welcome"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
          >
            <WelcomeScreen
              lang={lang}
              theme={theme}
              onToggleLang={() => setLang((l) => (l === 'id' ? 'en' : 'id'))}
              onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              onStart={async (u) => {
                setUser(u);
                await refreshRecentProjects();
              }}
              onOpenNadDirect={async (u) => {
                setUser(u);
                await refreshRecentProjects();
                await handleOpenNadFile();
              }}
            />
          </motion.div>
        ) : !activeProject ? (
          <motion.div
            key="screen-hub"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <ProjectHub
              lang={lang}
              theme={theme}
              user={user}
              recentProjects={recentProjects}
              onToggleLang={() => setLang((l) => (l === 'id' ? 'en' : 'id'))}
              onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              onSignOut={async () => {
                await clearActiveSession();
                setUser(null);
                setActiveProject(null);
              }}
              onCreateNewProject={handleCreateNewProject}
              onOpenRecentProject={handleOpenRecentProject}
              onDeleteRecentProject={handleDeleteRecentProject}
              onOpenNadFile={handleOpenNadFile}
              onRestoreZip={handleRestoreZip}
              onOpenPrivacyModal={() => setShowPrivacyModal(true)}
              onOpenTutorial={() => setShowTutorialModal(true)}
            />
          </motion.div>
        ) : (
          <motion.div
            key="screen-workspace"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="h-screen w-screen overflow-hidden flex bg-[#FBFBF9] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 print:h-auto print:w-full print:overflow-visible print:block print:bg-white print:text-slate-900"
          >
            <Sidebar
              lang={lang}
              theme={theme}
              user={user}
              projectType={activeProject.manifest.projectType}
              activeModule={activeModule}
              collapsed={sidebarCollapsed}
              mobileOpen={mobileMenuOpen}
              onSelectModule={setActiveModule}
              onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
              onCloseMobile={() => setMobileMenuOpen(false)}
              onBackToHub={() => {
                setActiveProject(null);
                refreshRecentProjects();
              }}
              onToggleLang={() => setLang((l) => (l === 'id' ? 'en' : 'id'))}
              onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              onOpenPrivacyModal={() => setShowPrivacyModal(true)}
              onOpenTutorial={() => setShowTutorialModal(true)}
              onSignOut={async () => {
                await clearActiveSession();
                setActiveProject(null);
                setUser(null);
              }}
            />

            <div className="flex-1 flex flex-col min-w-0 min-h-0 print:block print:h-auto print:overflow-visible">
              <TopWorkspaceBar
                lang={lang}
                projectName={activeProject.manifest.name}
                activeModule={activeModule}
                isEncrypted={Boolean(activePassword) || activeProject.manifest.encrypted}
                hasFileHandle={Boolean(activeFileHandle || activeDesktopPath)}
                fileName={activeFileName}
                isDirtyNad={isDirtyNad}
                lastLocalSavedAt={lastLocalSavedAt}
                interfaceStyle={interfaceStyle}
                canUndo={past.length > 0}
                canRedo={future.length > 0}
                onOpenMobileMenu={() => setMobileMenuOpen(true)}
                onChangeInterfaceStyle={setInterfaceStyle}
                onSaveNad={handleSaveNad}
                onSaveNadAs={handleSaveNadAs}
                onExportZip={handleExportZip}
                onOpenEncryptModal={() => setShowEncryptModal(true)}
                onOpenTutorial={() => setShowTutorialModal(true)}
                onUndo={handleUndo}
                onRedo={handleRedo}
              />

              <AnimatePresence mode="wait">
                <motion.div
                  key={activeModule}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  className="flex-1 flex flex-col min-h-0 min-w-0 print:block print:h-auto print:overflow-visible"
                >
                  {activeModule === 'data' || activeModule === 'console' ? (
                    <DataEditorWorkspace
                      lang={lang}
                      interfaceStyle={activeModule === 'console' ? 'stata' : interfaceStyle}
                      projectName={activeProject.manifest.name}
                      variables={activeProject.variables}
                      rows={activeProject.rows}
                      activeFilter={activeProject.activeFilter ?? ''}
                      canUndo={past.length > 0}
                      canRedo={future.length > 0}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      onUpdateDataset={handleUpdateDataset}
                      analyses={activeProject.analyses}
                      onUpdateFilter={(filterExpr) =>
                        setActiveProject((prev) =>
                          prev ? { ...prev, activeFilter: filterExpr } : prev
                        )
                      }
                      onSaveNad={handleSaveNad}
                      onNavigateModule={setActiveModule}
                    />
                  ) : activeModule === 'stats' ? (
                    <UnifiedStatsWorkbench
                      lang={lang}
                      variables={activeProject.variables}
                      rows={activeProject.rows}
                      savedAnalyses={activeProject.analyses ?? []}
                      onSaveAnalysis={handleSaveAnalysis}
                      onDeleteSavedAnalysis={handleDeleteSavedAnalysis}
                      onNavigateModule={setActiveModule}
                    />
                  ) : activeModule === 'qualitative' ? (
                    <QualitativeWorkspace
                      lang={lang}
                      projectName={activeProject.manifest.name}
                      qualitative={
                        activeProject.qualitative ?? {
                          documents: [],
                          codes: [],
                          quotations: [],
                          memos: [],
                          relations: [],
                          nodePositions: {},
                        }
                      }
                      onUpdateQualitative={handleUpdateQualitative}
                      onNavigateModule={setActiveModule}
                    />
                  ) : activeModule === 'report' ? (
                    <ReportWorkspace
                      lang={lang}
                      project={activeProject}
                      onUpdateReports={handleUpdateReports}
                      onUpdateQualitative={handleUpdateQualitative}
                      onNavigateModule={setActiveModule}
                    />
                  ) : (
                    <ModulePlaceholder
                      lang={lang}
                      module={activeModule}
                      rowCount={activeProject.rows.length}
                      varCount={activeProject.variables.length}
                      onBackToDataEditor={() => setActiveModule('data')}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global Modals & Indicators */}
      <LocalPrivacyModal
        lang={lang}
        isOpen={showPrivacyModal}
        hasFileHandle={Boolean(activeFileHandle || activeDesktopPath)}
        fileName={activeFileName}
        isEncrypted={Boolean(activePassword) || Boolean(activeProject?.manifest.encrypted)}
        onClose={() => setShowPrivacyModal(false)}
      />

      <OnboardingTour
        lang={lang}
        isOpen={showTutorialModal && Boolean(currentTourScreen)}
        screen={currentTourScreen ?? 'hub'}
        activeModule={activeModule}
        onClose={handleCloseTutorial}
      />

      <NadPasswordModal
        lang={lang}
        mode="set_password"
        projectName={activeProject?.manifest.name ?? ''}
        isOpen={showEncryptModal}
        onCancel={() => setShowEncryptModal(false)}
        onConfirm={(pw) => {
          setActivePassword(pw);
          setActiveProject((prev) =>
            prev
              ? {
                  ...prev,
                  manifest: { ...prev.manifest, encrypted: Boolean(pw) },
                }
              : prev
          );
          setIsDirtyNad(true);
          setShowEncryptModal(false);
          showToast(
            pw
              ? lang === 'id'
                ? 'Enkripsi AES-GCM diaktifkan. Klik Simpan untuk menulis ke .nad.'
                : 'AES-GCM encryption enabled. Click Save to write .nad.'
              : lang === 'id'
                ? 'Enkripsi proyek dinonaktifkan.'
                : 'Encryption removed.'
          );
        }}
      />

      <NadPasswordModal
        lang={lang}
        mode="decrypt"
        projectName={pendingDecrypt?.projectName ?? ''}
        isOpen={Boolean(pendingDecrypt)}
        error={pendingDecrypt?.error}
        onCancel={() => setPendingDecrypt(null)}
        onConfirm={handleDecryptConfirm}
      />

      <OfflineIndicator lang={lang} />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            role="status"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-medium shadow-lg"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
