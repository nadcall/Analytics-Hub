export interface ElectronNadFilePayload {
  filePath: string;
  fileName: string;
  bytes: Uint8Array;
}

export interface ElectronAPI {
  isDesktop: boolean;
  consumePendingNadFile: () => Promise<ElectronNadFilePayload | null>;
  onOpenNadFile: (callback: (payload: ElectronNadFilePayload) => void) => () => void;
  openFileDialog: (
    extensions: string[],
    description?: string
  ) => Promise<ElectronNadFilePayload | null>;
  saveNadDialog: (
    bytes: Uint8Array,
    suggestedName: string
  ) => Promise<{ saved: boolean; filePath?: string; fileName?: string; canceled?: boolean }>;
  writeFilePath: (filePath: string, bytes: Uint8Array) => Promise<boolean>;
  openExternal: (url: string) => Promise<void>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
