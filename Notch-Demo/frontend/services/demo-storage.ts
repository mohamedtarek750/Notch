import { isLiveMode } from "./api-mode";

/** Demo screens can keep working in memory when the live client is enabled. */
export const demoStorage = {
  getItem(name: string): string | null {
    return isLiveMode() ? null : window.localStorage.getItem(name);
  },
  setItem(name: string, value: string): void {
    if (!isLiveMode()) window.localStorage.setItem(name, value);
  },
  removeItem(name: string): void {
    if (!isLiveMode()) window.localStorage.removeItem(name);
  },
};
