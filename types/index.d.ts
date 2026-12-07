export type Switches = { egoist: boolean; report: boolean; regulate: boolean; regulateAuto: boolean }

declare module 'claude-code' {
  interface PluginState {
    egoist: { switches: Shaped<Switches>; touched: string[]; findings: string }
  }
}
