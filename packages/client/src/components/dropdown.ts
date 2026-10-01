/**
 * Shared top-bar dropdown behavior: outside-click close, Escape close,
 * focus return to the trigger, and single-open coordination between the
 * notification bell and the profile menu.
 */
import { useEffect, useRef, type RefObject } from "react";

const DROPDOWN_OPEN_EVENT = "ntk-dropdown-open";

/** Tell other dropdowns to close (only one top-bar dropdown open at a time). */
export function announceDropdownOpen(id: string): void {
  window.dispatchEvent(new CustomEvent(DROPDOWN_OPEN_EVENT, { detail: { id } }));
}

export interface UseDropdownOptions {
  /** Stable id of this dropdown (used for single-open coordination). */
  id: string;
  open: boolean;
  close: () => void;
  /** Ref of the trigger button — focus returns here on Escape. */
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

/**
 * Wire outside-pointerdown + Escape close and single-open coordination for a
 * dropdown. Returns a ref to attach to the dropdown panel (outside clicks
 * INSIDE the panel do not close it).
 */
export function useDropdownBehavior({ id, open, close, triggerRef }: UseDropdownOptions) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRefInternal = useRef<HTMLButtonElement | null>(null);
  const trigger = triggerRef ?? triggerRefInternal;

  useEffect(() => {
    if (!open) return;

    announceDropdownOpen(id);

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (trigger.current?.contains(target)) return; // trigger toggles itself
      close();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
        trigger.current?.focus();
      }
    }
    function onOtherDropdown(event: Event) {
      const detail = (event as CustomEvent<{ id: string }>).detail;
      if (detail?.id !== id) close();
    }

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener(DROPDOWN_OPEN_EVENT, onOtherDropdown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(DROPDOWN_OPEN_EVENT, onOtherDropdown);
    };
  }, [id, open, close, trigger]);

  return panelRef;
}
