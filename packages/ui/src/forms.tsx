import { css, styled, t } from "@susanbdev/styled";

const danger = css`
  border-color: ${t.color.dangerBorder};
`;

export interface FormStyle {
  density?: "compact" | "comfortable";
  invalid?: boolean;
}

export const Form = styled.form<FormStyle>`
  display: grid;
  gap: ${t.space.lg};
  min-width: 0;

  ${p => p.density === "compact" && css`
    gap: ${t.space.sm};
  `}

  ${p => p.density === "comfortable" && css`
    gap: ${t.space.xl};
  `}

  ${({ invalid }) => invalid && danger}
`;

export const Fieldset = styled.fieldset`
  margin: 0;
  padding: ${t.space[4]} ${t.space[4]};
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.md};
  background: ${t.color.surface};
  display: grid;
  gap: ${t.space[4]};
  min-width: 0;

  &:disabled {
    opacity: ${t.state.disabledOpacity};
  }
`;

export const Legend = styled.legend`
  padding: 0 ${t.space[2]};
  color: ${t.color.text};
  font-size: ${t.fontSize.sm};
  font-weight: ${t.fontWeight.semibold};
  line-height: ${t.lineHeight.tight};
`;

export interface TextareaStyle {
  invalid?: boolean;
  mono?: boolean;
  resize?: "vertical" | "none" | "both";
}

export const Textarea = styled.textarea<TextareaStyle>`
  width: 100%;
  min-width: 0;
  min-height: 92px;
  padding: ${t.space[2]} ${t.space[3]};
  border: 1px solid ${t.color.border};
  border-radius: ${t.radius.md};
  background: ${t.color.surface};
  color: ${t.color.text};
  font-size: ${t.fontSize.sm};
  line-height: ${t.lineHeight.normal};
  resize: vertical;

  &::placeholder {
    color: ${t.color.muted};
  }

  &:disabled {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }

  &[aria-invalid="true"],
  &:user-invalid {
    border-color: ${t.color.danger};
  }

  ${p => p.mono && css`
    font-family: ${t.font.mono};
  `}

  ${p => p.resize === "none" && css` resize: none; `}
  ${p => p.resize === "both" && css` resize: both; `}
`;

export interface RadioStyle {
  invalid?: boolean;
}

export const Radio = styled.input.attrs({ type: "radio" })<RadioStyle>`
  appearance: none;
  margin: 0;
  width: 18px;
  height: 18px;
  border: 1.5px solid ${t.color.borderStrong};
  border-radius: ${t.radius.pill};
  background: ${t.color.surface};
  display: inline-grid;
  place-content: center;
  cursor: pointer;
  flex-shrink: 0;

  &::before {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: ${t.radius.pill};
    background: ${t.color.onPrimary};
    transform: scale(0);
    transition: transform ${t.motion.fast} ${t.ease.tactile};
  }

  &:checked {
    background: ${t.color.primary};
    border-color: ${t.color.primary};
  }

  &:checked::before {
    transform: scale(1);
  }

  &:disabled {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }

  &[aria-invalid="true"] {
    border-color: ${t.color.danger};
  }
`;

export interface SwitchStyle {
  invalid?: boolean;
}

export const Switch = styled.input.attrs({
  type: "checkbox",
  role: "switch"
})<SwitchStyle>`
  appearance: none;
  margin: 0;
  position: relative;
  width: 38px;
  height: 22px;
  border: 1px solid ${t.color.borderStrong};
  border-radius: ${t.radius.pill};
  background: ${t.color.inset};
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color ${t.motion.fast} ${t.ease.outExpo}, border-color ${t.motion.fast} ${t.ease.outExpo};

  &::before {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: ${t.radius.pill};
    background: ${t.color.surface};
    box-shadow: ${t.shadow.xs};
    transition: transform ${t.motion.fast} ${t.ease.tactile};
  }

  &:checked {
    background: ${t.color.primary};
    border-color: ${t.color.primary};
  }

  &:checked::before {
    background: ${t.color.onPrimary};
    transform: translateX(16px);
  }

  &:disabled {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }

  &[aria-invalid="true"] {
    border-color: ${t.color.danger};
  }
`;

export interface RangeStyle {
  compact?: boolean;
}

export const Range = styled.input.attrs({ type: "range" })<RangeStyle>`
  width: 100%;
  min-height: ${t.size.control.md};
  accent-color: ${t.color.primary};
  background: transparent;
  cursor: pointer;

  &:disabled {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }

  ${p => p.compact && css`
    min-height: ${t.size.control.sm};
  `}
`;

export interface FileStyle {
  invalid?: boolean;
}

export const FileInput = styled.input.attrs({ type: "file" })<FileStyle>`
  width: 100%;
  min-width: 0;
  min-height: ${t.size.control.md};
  padding: 4px;
  border: 1px dashed ${t.color.borderStrong};
  border-radius: ${t.radius.md};
  background: ${t.color.surface};
  color: ${t.color.muted};
  font-size: ${t.fontSize.sm};

  &::file-selector-button {
    margin-inline-end: ${t.space[3]};
    padding: 4px ${t.space[3]};
    border: 1px solid ${t.color.border};
    border-radius: ${t.radius.sm};
    background: ${t.color.raised};
    color: ${t.color.text};
    font: inherit;
    font-weight: ${t.fontWeight.medium};
    cursor: pointer;
  }

  &:disabled {
    opacity: ${t.state.disabledOpacity};
    cursor: not-allowed;
  }

  &[aria-invalid="true"] {
    border-color: ${t.color.danger};
  }
`;

export const ErrorSummary = styled.section.attrs({
  role: "alert",
  tabIndex: -1
})`
  display: flex;
  flex-direction: column;
  gap: ${t.space[2]};
  padding: ${t.space[3]} ${t.space[4]};
  border: 1px solid ${t.color.dangerBorder};
  border-inline-start-width: 4px;
  border-radius: ${t.radius.md};
  background: ${t.color.dangerSurface};
  color: ${t.color.text};
`;
