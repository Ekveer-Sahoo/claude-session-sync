export interface SyncStatus {
  accounts: number
  missing: number
  total: number
  isSyncing: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'session-sync': {
      status: Shaped<SyncStatus | null>
    }
  }
}
