// File System Access API + graceful browser download/upload fallback for .nad & .zip

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: {
    description?: string;
    accept: Record<string, string[]>;
  }[];
}

interface OpenFilePickerOptions {
  multiple?: boolean;
  types?: {
    description?: string;
    accept: Record<string, string[]>;
  }[];
}

type WindowWithFSA = Window & {
  showOpenFilePicker?: (opts?: OpenFilePickerOptions) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (opts?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
};

export function supportsFileSystemAccess(): boolean {
  const w = window as WindowWithFSA;
  return typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function';
}

export function triggerBlobDownload(bytes: Uint8Array | string, fileName: string, mimeType: string): void {
  const blobPart: BlobPart = typeof bytes === 'string' ? bytes : bytes.slice().buffer;
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function openFileWithPickerOrFallback(acceptExtensions: string[]): Promise<{
  bytes: Uint8Array;
  fileName: string;
  handle?: FileSystemFileHandle;
  filePath?: string;
} | null> {
  if (window.electronAPI?.openFileDialog) {
    const picked = await window.electronAPI.openFileDialog(
      acceptExtensions,
      acceptExtensions.includes('.nad') ? 'AnalyticsHub Project (.nad)' : 'Backup Archive (.zip)'
    );
    if (!picked) return null;
    return {
      bytes: new Uint8Array(picked.bytes),
      fileName: picked.fileName,
      filePath: picked.filePath,
    };
  }

  const w = window as WindowWithFSA;
  if (typeof w.showOpenFilePicker === 'function') {
    try {
      const [handle] = await w.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'AnalyticsHub Project (.nad)',
            accept: {
              'application/x-nad': acceptExtensions,
            },
          },
        ],
      });
      const file = await handle.getFile();
      const buf = await file.arrayBuffer();
      return { bytes: new Uint8Array(buf), fileName: file.name, handle };
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return null;
      // If picker blocked in iframe/security context, fall through to <input type="file">
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = acceptExtensions.join(',');
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const buf = await file.arrayBuffer();
      resolve({ bytes: new Uint8Array(buf), fileName: file.name });
    };
    input.click();
  });
}

export async function writeBytesToFileHandle(
  handle: FileSystemFileHandle,
  bytes: Uint8Array
): Promise<boolean> {
  try {
    const writable = await handle.createWritable();
    await writable.write(bytes.buffer as ArrayBuffer);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function saveNadWithPickerOrFallback(
  bytes: Uint8Array,
  suggestedName: string
): Promise<{
  saved: boolean;
  handle?: FileSystemFileHandle;
  filePath?: string;
  fileName?: string;
  usedFallback: boolean;
}> {
  const safeName = suggestedName.endsWith('.nad') ? suggestedName : `${suggestedName}.nad`;

  if (window.electronAPI?.saveNadDialog) {
    const res = await window.electronAPI.saveNadDialog(bytes, safeName);
    if (!res.saved || res.canceled) {
      return { saved: false, usedFallback: false };
    }
    return {
      saved: true,
      filePath: res.filePath,
      fileName: res.fileName,
      usedFallback: false,
    };
  }

  const w = window as WindowWithFSA;

  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: safeName,
        types: [
          {
            description: 'AnalyticsHub Project (.nad)',
            accept: {
              'application/x-nad': ['.nad'],
            },
          },
        ],
      });
      const ok = await writeBytesToFileHandle(handle, bytes);
      if (ok) {
        return { saved: true, handle, usedFallback: false };
      }
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        return { saved: false, usedFallback: false };
      }
      // Fall through to blob download if blocked by iframe/permissions
    }
  }

  triggerBlobDownload(bytes, safeName, 'application/x-nad');
  return { saved: true, usedFallback: true };
}
