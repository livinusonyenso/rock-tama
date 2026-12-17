"use client";
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * True once React has hydrated this page. Under Partial Prerendering a Server Action form submitted before
 * hydration (native POST) gets only the dynamic part of the page back and the browser shows a blank page,
 * so action buttons stay disabled until the page is interactive (D-146).
 */
export function useHydrated() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
