export interface SyncStatus {
  accounts: number
  missing: number
  total: number
  /** Accounts whose sidebar sections are out of date */
  sections: number
  isSyncing: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'session-sync': {
      status: Shaped<SyncStatus | null>
    }
  }
}
