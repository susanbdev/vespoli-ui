"use client";

import * as React from "react";
import type { ComponentPropsWithRef, Ref, SyntheticEvent } from "react";
import { styled, t } from "@susanbdev/styled";
import { morphClose, morphOpen } from "./transitions.ts";

const DialogBox = styled.dialog`
  margin: auto;
  max-width: min(560px, calc(100vw - 32px));
  width: 100%;
  padding: ${t.space[5]} ${t.space[6]};
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.lg};
  background: ${t.color.overlay};

  &::backdrop {
    background: #05080cb8;
  }
`;

export interface DialogProps
  extends Omit<
    ComponentPropsWithRef<"dialog">,
    "open" | "onClose" | "style" | "dangerouslySetInnerHTML"
  > {
  open: boolean;
  onClose?: () => void;
  loading?: boolean;
}

function assignRef<T>(ref: Ref<T> | undefined, node: T | null): void {
  if (!ref) return;
  if (typeof ref === "function") {
    ref(node);
  } else {
    (ref as { current: T | null }).current = node;
  }
}

function syncDialogElement(el: HTMLDialogElement | null, open: boolean): void {
  if (!el) return;
  const isOpen = Boolean(el.open);
  if (open && !isOpen) {
    if (typeof el.showModal === "function") {
      void morphOpen(el, () => {
        el.showModal();
      });
    } else {
      el.setAttribute("open", "");
    }
  } else if (!open && isOpen) {
    if (typeof el.close === "function") {
      void morphClose(el, () => {
        el.close();
      });
    } else {
      el.removeAttribute("open");
    }
  }
}

export function Dialog({
  open,
  onClose,
  loading = false,
  onCancel,
  ref,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: DialogProps) {
  let elementRef: HTMLDialogElement | null = null;

  React.useEffect(() => {
    syncDialogElement(elementRef, open);
  }, [open]);

  const bindRef = (node: HTMLDialogElement | null) => {
    elementRef = node;
    assignRef(ref, node);
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement, Event>) => {
    onCancel?.(event);
    event.preventDefault();
    onClose?.();
  };

  const handleNativeClose = () => {
    if (open) {
      onClose?.();
    }
  };

  return (
    <DialogBox
      {...props}
      ref={bindRef}
      data-vui-morph-target={open ? "dialog" : undefined}
      data-loading={loading ? "true" : undefined}
      aria-busy={loading ? true : undefined}
      onCancel={handleCancel}
      onClose={handleNativeClose}
      className={className}
    />
  );
}

export interface InspectorStyle {
  drawer?: "right" | "bottom";
}

const InspectorBox = styled.dialog<InspectorStyle>`
  margin: 0 0 0 auto;
  height: 100dvh;
  max-height: 100dvh;
  width: min(440px, 100vw);
  padding: ${t.space[5]} ${t.space[5]};
  border: 0;
  border-left: 1px solid ${t.color.border};
  background: ${t.color.overlay};

  &::backdrop {
    background: #05080cb8;
  }

  ${p => p.drawer === "bottom" && css`
    margin: auto 0 0 0;
    width: 100vw;
    max-width: 100vw;
    height: min(420px, 80dvh);
    border-left: 0;
    border-top: 1px solid ${t.color.border};
  `}
`;

const INSPECTOR_DRAWER_MAP: Readonly<Record<string, string>> = Object.freeze({
  __proto__: null,
  right: "vui-inspector--drawer-right",
  bottom: "vui-inspector--drawer-bottom"
} as unknown as Record<string, string>);

export interface InspectorProps
  extends Omit<
    ComponentPropsWithRef<"dialog">,
    "open" | "onClose" | "style" | "dangerouslySetInnerHTML"
  > {
  open: boolean;
  onClose?: () => void;
  loading?: boolean;
  drawer?: "right" | "bottom";
}

export function Inspector({
  open,
  onClose,
  loading = false,
  drawer = "right",
  onCancel,
  ref,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: InspectorProps) {
  let elementRef: HTMLDialogElement | null = null;

  React.useEffect(() => {
    syncDialogElement(elementRef, open);
  }, [open]);

  const bindRef = (node: HTMLDialogElement | null) => {
    elementRef = node;
    assignRef(ref, node);
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement, Event>) => {
    onCancel?.(event);
    event.preventDefault();
    onClose?.();
  };

  const drawerCls = Object.hasOwn(INSPECTOR_DRAWER_MAP, String(drawer))
    ? INSPECTOR_DRAWER_MAP[String(drawer)]!
    : INSPECTOR_DRAWER_MAP.right!;
  const cls = drawerCls + (className ? " " + className : "");

  return (
    <InspectorBox
      {...props}
      ref={bindRef}
      data-vui-morph-target={open ? "inspector" : undefined}
      data-loading={loading ? "true" : undefined}
      aria-busy={loading ? true : undefined}
      onCancel={handleCancel}
      onClose={() => {
        if (open) onClose?.();
      }}
      className={cls}
    />
  );
}

const PopoverBox = styled.div`
  margin: auto;
  min-width: 200px;
  max-width: min(380px, calc(100vw - 24px));
  padding: ${t.space[3]} ${t.space[4]};
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.md};
  background: ${t.color.elevated};
  color: ${t.color.text};
  box-shadow: ${t.shadow.md};
`;

function syncPopoverElement(el: HTMLElement | null, open: boolean | undefined): void {
  if (!el || open === undefined) return;
  const popEl = el as HTMLElement & {
    showPopover?: () => void;
    hidePopover?: () => void;
    matches?: (sel: string) => boolean;
  };
  let isOpen = false;
  try {
    isOpen = Boolean(popEl.matches?.(":popover-open"));
  } catch {
    isOpen = el.hasAttribute("data-open");
  }
  if (open && !isOpen) {
    if (typeof popEl.showPopover === "function") {
      try {
        popEl.showPopover();
      } catch {
        el.setAttribute("data-open", "true");
      }
    } else {
      el.setAttribute("data-open", "true");
    }
  } else if (!open && isOpen) {
    if (typeof popEl.hidePopover === "function") {
      try {
        popEl.hidePopover();
      } catch {
        el.removeAttribute("data-open");
      }
    } else {
      el.removeAttribute("data-open");
    }
  }
}

export interface PopoverProps
  extends Omit<ComponentPropsWithRef<"div">, "style" | "dangerouslySetInnerHTML"> {
  open?: boolean;
  mode?: "auto" | "manual";
}

export function Popover({
  open,
  mode = "auto",
  ref,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: PopoverProps) {
  let elementRef: HTMLDivElement | null = null;

  React.useEffect(() => {
    syncPopoverElement(elementRef, open);
  }, [open]);

  const bindRef = (node: HTMLDivElement | null) => {
    elementRef = node;
    assignRef(ref, node);
  };

  return (
    <PopoverBox
      {...props}
      ref={bindRef}
      popover={mode}
      data-open={open ? "true" : undefined}
      className={className}
    />
  );
}

export interface TooltipStyle {
  placement?: "top" | "bottom" | "left" | "right";
  open?: boolean;
}

const TooltipBox = styled.span.attrs({ role: "tooltip" })<TooltipStyle>`
  display: inline-flex;
  align-items: center;
  max-width: 260px;
  padding: 4px ${t.space[2]};
  border-radius: ${t.radius.sm};
  background: ${t.color.text};
  color: ${t.color.inverse};
  font-size: ${t.fontSize.xs};
  line-height: ${t.lineHeight.tight};
  box-shadow: ${t.shadow.sm};
  pointer-events: none;
  z-index: ${t.zIndex.tooltip};

  &[hidden] {
    display: none;
  }

  &.vui-tooltip--placement-bottom {
    margin-top: 4px;
  }
`;

const TOOLTIP_PLACEMENT_MAP: Readonly<Record<string, string>> = Object.freeze({
  __proto__: null,
  top: "vui-tooltip--placement-top",
  bottom: "vui-tooltip--placement-bottom",
  left: "vui-tooltip--placement-left",
  right: "vui-tooltip--placement-right"
} as unknown as Record<string, string>);

export interface TooltipProps
  extends Omit<ComponentPropsWithRef<"span">, "style" | "dangerouslySetInnerHTML"> {
  open?: boolean;
  placement?: "top" | "bottom" | "left" | "right";
}

export function Tooltip({
  open = true,
  placement = "top",
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: TooltipProps) {
  const placeCls = Object.hasOwn(TOOLTIP_PLACEMENT_MAP, String(placement))
    ? TOOLTIP_PLACEMENT_MAP[String(placement)]!
    : TOOLTIP_PLACEMENT_MAP.top!;
  const cls = placeCls + (className ? " " + className : "");
  return (
    <TooltipBox
      {...props}
      hidden={!open ? true : undefined}
      className={cls}
    />
  );
}
