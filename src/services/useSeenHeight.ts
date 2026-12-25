import { useSyncExternalStore } from 'react';

const seen = () => (typeof window === 'undefined' ? undefined : window.visualViewport) ?? undefined;
const subscribe = (l: () => void) => {
  seen()?.addEventListener('resize', l);
  return () => seen()?.removeEventListener('resize', l);
};
const nothing = () => () => {};

/** The part of a browser window that its keyboard leaves free, while `on`. On the phone, the app itself makes room. */
export const useSeenHeight = (on: boolean): number | undefined =>
  useSyncExternalStore(on ? subscribe : nothing, () => (on ? seen()?.height : undefined));
