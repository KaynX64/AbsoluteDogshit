// desktop/src/electron.d.ts
export {};

declare global {
  interface ElectronAPI {
    /**
     * Window chrome resolved by the main process. `customTitleBar` is true
     * when the app draws its own translucent title strip (Windows 11 22H2+); in
     * that case the native caption is hidden and no OS title text exists.
     */
    windowChrome: { title: string; customTitleBar: boolean; titleBarHeight: number };
    onFullScreenChange: (cb: (isFullScreen: boolean) => void) => () => void;

    printDocument: (options: { htmlContent: string }) => Promise<{ success: boolean; error?: string }>;
    showNotification: (options: { title: string; body: string }) => Promise<{ success: boolean; error?: string }>;

    // Offline SQLite Client Storage API
    offlineSetAccount: (id: number | null) => Promise<void>;
    offlineImportLegacy: (rows: unknown) => Promise<void>;
    offlineUnassignedAppointments: () => Promise<number[]>;
    offlineAssignLegacy: (data: { userId: number; ids: number[] }) => Promise<void>;
    offlineDiscardUnassigned: (expectedCount: number) => Promise<number>;
    offlinePendingCount: () => Promise<{ pending: number; needsReview: number; unassigned: number }>;
    offlineQueueMutation: (mutation: any) => Promise<{ success: boolean; error?: string }>;
    offlineGetPendingMutations: (limit?: number) => Promise<any[]>;
    offlineMarkSynced: (params: { client_mutation_id: string; user_id: number; server_record_id?: number | null }) => Promise<{ success: boolean }>;
    offlineCacheBootstrap: (data: { patients?: any[]; emrRecords?: any[]; resetScope?: boolean }) => Promise<{ success: boolean }>;
    offlineGetEmrHistory: (patientUserId: number) => Promise<any[]>;
    offlineSearchPatients: (query: string) => Promise<any[]>;
    offlineMarkFailed: (params: { client_mutation_id: string; user_id: number; sync_status: string }) => Promise<{ success: boolean }>;

        onUpdateStatus: (cb: (s: {
      state: 'checking' | 'available' | 'none' | 'downloading' | 'downloaded' | 'error';
      version?: string; percent?: number; message?: string;
    }) => void) => () => void;
    installUpdate: () => Promise<void>;
    getAppVersion: () => Promise<string>;

  }

  interface Window {
    electronAPI?: ElectronAPI;
  }
}