import type { ComponentPropsWithRef } from "react";
import { css, styled, t } from "@susanbdev/styled";

export interface ComboboxStyle {
  compact?: boolean;
  invalid?: boolean;
}

const ComboboxBox = styled.input.attrs({
  type: "text",
  role: "combobox",
  autoComplete: "off"
})<ComboboxStyle>`
  width: 100%;
  min-width: 0;
  min-height: ${t.size.control.md};
  padding: ${t.space[1]} ${t.space[3]};
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.md};
  background: ${t.color.surface};
  color: ${t.color.text};
  font-size: ${t.fontSize.sm};

  &::placeholder {
    color: ${t.color.muted};
  }

  &:disabled {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }

  &[aria-invalid="true"] {
    border-color: ${t.color.danger};
  }

  &.vui-combobox--compact {
    min-height: ${t.size.control.sm};
  }
`;

export interface ComboboxProps
  extends Omit<
    ComponentPropsWithRef<"input">,
    "style" | "dangerouslySetInnerHTML"
  > {
  expanded?: boolean;
  controlsId?: string;
  activeOptionId?: string;
  compact?: boolean;
  invalid?: boolean;
}

export function Combobox({
  expanded = false,
  controlsId,
  activeOptionId,
  compact = false,
  invalid = false,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: ComboboxProps) {
  const cls =
    (compact ? "vui-combobox--compact" : "") +
    (className ? (compact ? " " : "") + className : "");
  return (
    <ComboboxBox
      {...props}
      aria-expanded={expanded}
      aria-controls={controlsId}
      aria-activedescendant={expanded ? activeOptionId : undefined}
      aria-autocomplete={props["aria-autocomplete"] ?? "list"}
      aria-invalid={invalid ? true : undefined}
      className={cls || undefined}
    />
  );
}

export interface ListboxStyle {
  floating?: boolean;
}

const ListboxBox = styled.ul.attrs({ role: "listbox" })<ListboxStyle>`
  margin: 0;
  padding: ${t.space[1]};
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.md};
  background: ${t.color.elevated};
  box-shadow: ${t.shadow.sm};

  &.vui-listbox--floating {
    position: absolute;
    inset-inline: 0;
    top: calc(100% + 4px);
    z-index: ${t.zIndex.dropdown};
    box-shadow: ${t.shadow.md};
  }
`;

export interface ListboxProps
  extends Omit<ComponentPropsWithRef<"ul">, "style" | "dangerouslySetInnerHTML"> {
  multiselectable?: boolean;
  floating?: boolean;
}

export function Listbox({
  multiselectable = false,
  floating = false,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: ListboxProps) {
  const cls =
    (floating ? "vui-listbox--floating" : "") +
    (className ? (floating ? " " : "") + className : "");
  return (
    <ListboxBox
      {...props}
      aria-multiselectable={multiselectable ? true : undefined}
      className={cls || undefined}
    />
  );
}

export interface OptionStyle {
  selected?: boolean;
  highlighted?: boolean;
}

const OptionBox = styled.li.attrs({ role: "option" })<OptionStyle>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${t.space[2]};
  min-height: ${t.size.control.sm};
  padding: ${t.space[1]} ${t.space[2]};
  border-radius: ${t.radius.sm};
  color: ${t.color.text};
  font-size: ${t.fontSize.sm};
  cursor: pointer;
  user-select: none;

  &:hover,
  &[data-highlighted="true"] {
    background: ${t.color.raisedHover};
  }

  &[aria-selected="true"] {
    background: ${t.color.activeSurface};
    font-weight: ${t.fontWeight.medium};
  }

  &[aria-disabled="true"] {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }
`;

export interface OptionProps
  extends Omit<ComponentPropsWithRef<"li">, "style" | "dangerouslySetInnerHTML"> {
  selected?: boolean;
  highlighted?: boolean;
  disabled?: boolean;
}

export function Option({
  selected = false,
  highlighted = false,
  disabled = false,
  onClick,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: OptionProps) {
  return (
    <OptionBox
      {...props}
      aria-selected={selected}
      aria-disabled={disabled ? true : undefined}
      data-highlighted={highlighted ? "true" : undefined}
      onClick={disabled ? undefined : onClick}
      className={className}
    />
  );
}

export const Autocomplete = styled.div.attrs({
  "data-vui-autocomplete": "true"
})`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: ${t.space[1]};
  min-width: 0;
`;

const TypeaheadBox = styled.input.attrs({
  type: "text",
  role: "combobox",
  autoComplete: "off"
})<ComboboxStyle>`
  width: 100%;
  min-width: 0;
  min-height: ${t.size.control.md};
  padding: ${t.space[1]} ${t.space[3]};
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.md};
  background: ${t.color.surface};
  color: ${t.color.text};
  font-size: ${t.fontSize.sm};
  font-variant-ligatures: none;

  &::placeholder {
    color: ${t.color.muted};
  }

  &:disabled {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }

  &[aria-invalid="true"] {
    border-color: ${t.color.danger};
  }

  &.vui-typeahead--compact {
    min-height: ${t.size.control.sm};
  }
`;

export interface TypeaheadProps
  extends Omit<ComboboxProps, "aria-autocomplete"> {
  inlineCompletion?: boolean;
}

export function Typeahead({
  inlineCompletion = true,
  expanded = false,
  controlsId,
  activeOptionId,
  compact = false,
  invalid = false,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: TypeaheadProps) {
  const cls =
    (compact ? "vui-typeahead--compact" : "") +
    (className ? (compact ? " " : "") + className : "");
  return (
    <TypeaheadBox
      {...props}
      aria-expanded={expanded}
      aria-controls={controlsId}
      aria-activedescendant={expanded ? activeOptionId : undefined}
      aria-autocomplete={inlineCompletion ? "both" : "list"}
      aria-invalid={invalid ? true : undefined}
      className={cls || undefined}
    />
  );
}

export interface MultiSelectStyle {
  invalid?: boolean;
}

export const MultiSelect = styled.div.attrs({ role: "group" })<MultiSelectStyle>`
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${t.space[1]};
  min-height: ${t.size.control.md};
  padding: 4px ${t.space[2]};
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.md};
  background: ${t.color.surface};
  min-width: 0;

  &:focus-within {
    outline: ${t.focus.width} solid ${t.color.focus};
    outline-offset: ${t.focus.offset};
  }

  ${p => p.invalid && css`
    border-color: ${t.color.danger};
  `}
`;
