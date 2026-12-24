import type { VmstackApi } from './index'

declare global {
  interface Window {
    vmstack: VmstackApi
  }
}
