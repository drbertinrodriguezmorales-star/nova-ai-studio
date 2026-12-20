import type { NovaApiType } from '../../electron/preload';

declare global {
  interface Window {
    novaAPI: NovaApiType;
  }
}

export {};
