import type { ComponentPropsWithRef } from "react";
import { css, styled, t } from "@susanbdev/styled";
import { sanitizeHref } from "./layout.tsx";

export interface TextStyle {
  size?: "xs" | "sm" | "md" | "lg";
  tone?: "default" | "muted" | "primary" | "danger" | "success";
  weight?: "regular" | "medium" | "semibold" | "bold";
  mono?: boolean;
}

export const Text = styled.span<TextStyle>`
  color: ${t.color.text};
  font-size: ${t.fontSize.md};
  line-height: ${t.lineHeight.normal};

  ${p => p.size === "xs" && css` font-size: ${t.fontSize.xs}; `}
  ${p => p.size === "sm" && css` font-size: ${t.fontSize.sm}; `}
  ${p => p.size === "lg" && css` font-size: ${t.fontSize.lg}; `}

  ${p => p.tone === "muted" && css` color: ${t.color.muted}; `}
  ${p => p.tone === "primary" && css` color: ${t.color.primary}; `}
  ${p => p.tone === "danger" && css` color: ${t.color.danger}; `}
  ${p => p.tone === "success" && css` color: ${t.color.success}; `}

  ${p => p.weight === "medium" && css` font-weight: ${t.fontWeight.medium}; `}
  ${p => p.weight === "semibold" && css` font-weight: ${t.fontWeight.semibold}; `}
  ${p => p.weight === "bold" && css` font-weight: ${t.fontWeight.bold}; `}

  ${p => p.mono && css`
    font-family: ${t.font.mono};
    font-variant-numeric: tabular-nums;
  `}
`;

export interface ParagraphStyle {
  lead?: boolean;
  muted?: boolean;
  measure?: "narrow" | "reading" | "wide";
}

export const Paragraph = styled.p<ParagraphStyle>`
  margin: 0;
  color: ${t.color.text};
  font-size: ${t.fontSize.md};
  line-height: ${t.lineHeight.relaxed};

  ${p => p.lead && css`
    font-size: ${t.fontSize.lg};
  `}

  ${p => p.muted && css`
    color: ${t.color.muted};
  `}

  ${p => p.measure === "narrow" && css` max-width: 48ch; `}
  ${p => p.measure === "reading" && css` max-width: 68ch; `}
  ${p => p.measure === "wide" && css` max-width: 84ch; `}
`;

export interface LinkStyle {
  variant?: "default" | "muted" | "quiet";
}

const LinkBox = styled.a<LinkStyle>`
  color: ${t.color.primary};
  font-weight: ${t.fontWeight.medium};
  text-decoration: underline;
  text-underline-offset: 0.18em;
  transition: color ${t.motion.fast} ${t.ease.outExpo};

  &:hover {
    color: ${t.color.primaryHover};
  }

  &.vui-link--variant-muted {
    color: ${t.color.muted};
  }

  &.vui-link--variant-quiet {
    text-decoration: none;
  }
`;

const LINK_VARIANT_MAP: Readonly<Record<string, string>> = Object.freeze({
  __proto__: null,
  muted: "vui-link--variant-muted",
  quiet: "vui-link--variant-quiet"
} as unknown as Record<string, string>);

export interface LinkProps
  extends Omit<ComponentPropsWithRef<"a">, "style" | "dangerouslySetInnerHTML"> {
  variant?: "default" | "muted" | "quiet";
}

export function Link({
  variant = "default",
  href,
  className,
  style: _style,
  dangerouslySetInnerHTML: _dangerouslySetInnerHTML,
  ...props
}: LinkProps) {
  const safeHref = sanitizeHref(href);
  const vCls =
    variant !== "default" && Object.hasOwn(LINK_VARIANT_MAP, String(variant))
      ? LINK_VARIANT_MAP[String(variant)]!
      : "";
  const cls =
    vCls + (className ? (vCls ? " " : "") + className : "");
  return (
    <LinkBox
      {...props}
      href={safeHref}
      className={cls || undefined}
    />
  );
}

export const Quote = styled.blockquote`
  margin: 0;
  padding: ${t.space[2]} ${t.space[4]};
  border-inline-start: 3px solid ${t.color.primary};
  background: ${t.color.raised};
  border-radius: 0 ${t.radius.sm} ${t.radius.sm} 0;
  color: ${t.color.text};
  font-family: ${t.font.display};
  font-size: ${t.fontSize.lg};
  line-height: ${t.lineHeight.relaxed};
`;

export interface ImageStyle {
  rounded?: "none" | "sm" | "md" | "lg";
  aspect?: "auto" | "video" | "square";
  fit?: "cover" | "contain";
}

export const Image = styled.img.attrs({ loading: "lazy", decoding: "async" })<ImageStyle>`
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: ${t.radius.md};

  ${p => p.rounded === "none" && css` border-radius: 0; `}
  ${p => p.rounded === "sm" && css` border-radius: ${t.radius.sm}; `}
  ${p => p.rounded === "lg" && css` border-radius: ${t.radius.lg}; `}

  ${p => p.aspect === "video" && css` aspect-ratio: 16 / 9; width: 100%; `}
  ${p => p.aspect === "square" && css` aspect-ratio: 1 / 1; `}

  ${p => p.fit === "cover" && css` object-fit: cover; `}
  ${p => p.fit === "contain" && css` object-fit: contain; `}
`;

export const Figure = styled.figure`
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: ${t.space[2]};
  min-width: 0;
`;

export const Caption = styled.figcaption`
  color: ${t.color.muted};
  font-size: ${t.fontSize.xs};
  line-height: ${t.lineHeight.normal};
`;

export interface AvatarStyle {
  size?: "sm" | "md" | "lg";
  tone?: "neutral" | "primary" | "secondary" | "accent";
}

export const Avatar = styled.span.attrs({ role: "img" })<AvatarStyle>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: ${t.radius.pill};
  border: 1px solid ${t.color.border};
  background: ${t.color.raised};
  color: ${t.color.text};
  font-size: ${t.fontSize.xs};
  font-weight: ${t.fontWeight.semibold};
  text-transform: uppercase;
  user-select: none;
  flex-shrink: 0;

  ${p => p.size === "sm" && css`
    width: 26px;
    height: 26px;
    font-size: 0.6875rem;
  `}

  ${p => p.size === "lg" && css`
    width: 44px;
    height: 44px;
    font-size: ${t.fontSize.sm};
  `}

  ${p => p.tone === "primary" && css`
    background: ${t.color.primary};
    color: ${t.color.onPrimary};
    border-color: ${t.color.primary};
  `}

  ${p => p.tone === "secondary" && css`
    background: ${t.color.secondary};
    color: ${t.color.onSecondary};
    border-color: ${t.color.secondary};
  `}

  ${p => p.tone === "accent" && css`
    background: ${t.color.accent};
    color: ${t.color.onAccent};
    border-color: ${t.color.accent};
  `}
`;
