import type { ComponentPropsWithRef, ElementType, JSX } from "react";
import { THEME_PRESETS, TOKEN_LIST, t } from "./tokens.ts";
import type { ThemePreset, TokenDomain, TokenEntry, Tokens } from "./tokens.ts";

export { THEME_PRESETS, TOKEN_LIST, t };
export type { ThemePreset, TokenDomain, TokenEntry, Tokens };

export type Breakpoint = "xs" | "sm" | "md" | "lg" | "xl" | "xxl";

export interface CssFragment {
  readonly __vuiKind: "fragment";
  readonly cssText: string;
  readonly sharedName?: string;
}

export interface GlobalStyleBlock {
  readonly __vuiKind: "global";
  readonly layer:
    | "reset"
    | "tokens"
    | "typography"
    | "grid"
    | "components"
    | "transitions"
    | "utilities";
  readonly scssVars?: ReadonlyArray<{
    readonly name: string;
    readonly defaultValue: string;
  }>;
  readonly cssText: string;
}

export interface KeyframesRule {
  readonly __vuiKind: "keyframes";
  readonly name: string;
  readonly cssText: string;
}

export interface FontFaceDescriptor {
  readonly family: string;
  readonly src: string;
  readonly weight?: string;
  readonly style?: string;
  readonly display?: "auto" | "block" | "swap" | "fallback" | "optional";
  readonly unicodeRange?: string;
  readonly sizeAdjust?: string;
  readonly ascentOverride?: string;
  readonly descentOverride?: string;
  readonly lineGapOverride?: string;
}

export interface FontFaceBlock {
  readonly __vuiKind: "fontFace";
  readonly descriptor: FontFaceDescriptor;
  readonly cssText: string;
}

export type StyleValue = string | number | CssFragment | false | null | undefined;

export type StyleChunk<P = Record<string, unknown>> =
  | StyleValue
  | ((props: P) => StyleValue)
  | StyledComponent<ElementType, Record<string, unknown>>;

export type SafeDomProps<T extends ElementType> = Omit<
  ComponentPropsWithRef<T>,
  "style" | "dangerouslySetInnerHTML"
>;

export type StyledComponent<
  T extends ElementType,
  S extends object = Record<never, never>
> = ((props: Omit<SafeDomProps<T>, keyof S> & S) => JSX.Element) & {
  readonly vuiSelector?: string;
};

export interface StyledTag<T extends ElementType> {
  <S extends object = Record<never, never>>(
    strings: TemplateStringsArray,
    ...values: ReadonlyArray<StyleChunk<S>>
  ): StyledComponent<T, S>;
  attrs<A extends Partial<SafeDomProps<T>>>(
    defaultAttrs: A
  ): <S extends object = Record<never, never>>(
    strings: TemplateStringsArray,
    ...values: ReadonlyArray<StyleChunk<S>>
  ) => StyledComponent<T, S>;
}

const HTML_TAGS = [
  "a",
  "article",
  "aside",
  "blockquote",
  "button",
  "canvas",
  "caption",
  "code",
  "dd",
  "details",
  "dialog",
  "div",
  "dl",
  "dt",
  "figcaption",
  "fieldset",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "img",
  "input",
  "kbd",
  "label",
  "legend",
  "li",
  "main",
  "mark",
  "meter",
  "nav",
  "ol",
  "optgroup",
  "option",
  "output",
  "p",
  "pre",
  "progress",
  "q",
  "section",
  "select",
  "small",
  "span",
  "strong",
  "summary",
  "table",
  "tbody",
  "td",
  "textarea",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "ul"
] as const;

export type HtmlTagName = (typeof HTML_TAGS)[number];

export type StyledFactory = {
  <BaseProps extends object>(
    base: (props: BaseProps) => JSX.Element
  ): <S extends object = Record<never, never>>(
    strings: TemplateStringsArray,
    ...values: ReadonlyArray<StyleChunk<S>>
  ) => (
    props: Omit<BaseProps, keyof S | "style" | "dangerouslySetInnerHTML"> & S
  ) => JSX.Element;
} & {
  readonly [K in HtmlTagName]: StyledTag<K>;
};

function interpolateStatic(
  strings: TemplateStringsArray,
  values: ReadonlyArray<unknown>
): string {
  let out = "";
  for (let i = 0; i < strings.length; i += 1) {
    out += strings[i] ?? "";
    if (i < values.length) {
      const val = values[i];
      if (typeof val === "string" || typeof val === "number") {
        out += String(val);
      } else if (
        typeof val === "object" &&
        val !== null &&
        "__vuiKind" in val &&
        "cssText" in val &&
        typeof (val as { cssText: unknown }).cssText === "string"
      ) {
        out += (val as { cssText: string }).cssText;
      }
    }
  }
  return out;
}

export function css(
  strings: TemplateStringsArray,
  ...values: ReadonlyArray<unknown>
): string {
  return interpolateStatic(strings, values);
}

export function sharedCss(name: string) {
  return (
    strings: TemplateStringsArray,
    ...values: ReadonlyArray<unknown>
  ): CssFragment => ({
    __vuiKind: "fragment",
    sharedName: name,
    cssText: interpolateStatic(strings, values)
  });
}

export function globalCss(
  layer: GlobalStyleBlock["layer"],
  scssVars?: GlobalStyleBlock["scssVars"]
) {
  return (
    strings: TemplateStringsArray,
    ...values: ReadonlyArray<unknown>
  ): GlobalStyleBlock => ({
    __vuiKind: "global",
    layer,
    scssVars,
    cssText: interpolateStatic(strings, values)
  });
}

export function keyframes(name: string) {
  return (
    strings: TemplateStringsArray,
    ...values: ReadonlyArray<unknown>
  ): KeyframesRule => {
    const body = interpolateStatic(strings, values);
    return {
      __vuiKind: "keyframes",
      name,
      cssText: `@keyframes ${name} {\n${body}\n}`
    };
  };
}

export function fontFace(descriptor: FontFaceDescriptor): FontFaceBlock {
  const decls: string[] = [
    `  font-family: ${JSON.stringify(descriptor.family)};`,
    `  src: ${descriptor.src};`
  ];
  if (descriptor.weight) decls.push(`  font-weight: ${descriptor.weight};`);
  if (descriptor.style) decls.push(`  font-style: ${descriptor.style};`);
  if (descriptor.display) decls.push(`  font-display: ${descriptor.display};`);
  if (descriptor.unicodeRange) decls.push(`  unicode-range: ${descriptor.unicodeRange};`);
  if (descriptor.sizeAdjust) decls.push(`  size-adjust: ${descriptor.sizeAdjust};`);
  if (descriptor.ascentOverride) decls.push(`  ascent-override: ${descriptor.ascentOverride};`);
  if (descriptor.descentOverride) decls.push(`  descent-override: ${descriptor.descentOverride};`);
  if (descriptor.lineGapOverride) decls.push(`  line-gap-override: ${descriptor.lineGapOverride};`);
  return {
    __vuiKind: "fontFace",
    descriptor,
    cssText: `@font-face {\n${decls.join("\n")}\n}`
  };
}

const BREAKPOINT_PX: Record<Exclude<Breakpoint, "xs">, string> = {
  sm: "576px",
  md: "768px",
  lg: "992px",
  xl: "1200px",
  xxl: "1400px"
};

export const media = {
  motionAllowed(strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): string {
    return `@media (prefers-reduced-motion: no-preference) {\n${css(strings, ...values)}\n}`;
  },
  reducedMotion(strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): string {
    return `@media (prefers-reduced-motion: reduce) {\n${css(strings, ...values)}\n}`;
  },
  forcedColors(strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): string {
    return `@media (forced-colors: active) {\n${css(strings, ...values)}\n}`;
  },
  light(strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): string {
    return `@media (prefers-color-scheme: light) {\n${css(strings, ...values)}\n}`;
  },
  dark(strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): string {
    return `@media (prefers-color-scheme: dark) {\n${css(strings, ...values)}\n}`;
  },
  up(bp: Exclude<Breakpoint, "xs">) {
    return (strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): string =>
      `@media (min-width: ${BREAKPOINT_PX[bp]}) {\n${css(strings, ...values)}\n}`;
  }
} as const;

export const container = {
  up(minWidth: string, name?: string) {
    const prefix = name ? `${name} ` : "";
    return (strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): string =>
      `@container ${prefix}(min-width: ${minWidth}) {\n${css(strings, ...values)}\n}`;
  }
} as const;

export interface TokenConfigInput {
  readonly color?: Readonly<Partial<Record<keyof Tokens["color"], string>>>;
  readonly focus?: Readonly<Partial<Record<keyof Tokens["focus"], string>>>;
  readonly state?: Readonly<Partial<Record<keyof Tokens["state"], string>>>;
  readonly border?: Readonly<Partial<Record<keyof Tokens["border"], string>>>;
  readonly radius?: Readonly<Partial<Record<keyof Tokens["radius"], string>>>;
  readonly font?: Readonly<Partial<Record<keyof Tokens["font"], string>>>;
  readonly fontSize?: Readonly<Partial<Record<keyof Tokens["fontSize"], string>>>;
  readonly fontWeight?: Readonly<Partial<Record<keyof Tokens["fontWeight"], string>>>;
  readonly lineHeight?: Readonly<Partial<Record<keyof Tokens["lineHeight"], string>>>;
  readonly letterSpacing?: Readonly<Partial<Record<keyof Tokens["letterSpacing"], string>>>;
  readonly space?: Readonly<Partial<Record<keyof Tokens["space"], string>>>;
  readonly size?: {
    readonly control?: Readonly<Partial<Record<keyof Tokens["size"]["control"], string>>>;
  };
  readonly breakpoint?: Readonly<Partial<Record<keyof Tokens["breakpoint"], string>>>;
  readonly grid?: Readonly<Partial<Record<keyof Tokens["grid"], string>>>;
  readonly container?: Readonly<Partial<Record<keyof Tokens["container"], string>>>;
  readonly shadow?: Readonly<Partial<Record<keyof Tokens["shadow"], string>>>;
  readonly zIndex?: Readonly<Partial<Record<keyof Tokens["zIndex"], string>>>;
  readonly motion?: Readonly<Partial<Record<keyof Tokens["motion"], string>>>;
  readonly ease?: Readonly<Partial<Record<keyof Tokens["ease"], string>>>;
  readonly dark?: Readonly<Record<string, string>>;
  readonly themes?: ReadonlyArray<ThemePreset>;
}

export interface GlobalTokenConfig {
  readonly __vuiKind: "tokenConfig";
  readonly tokens: TokenConfigInput;
}

export interface ConfigRule {
  readonly __vuiKind: "componentConfig";
  readonly componentName: string;
  readonly scssBody: string;
}

export function configure(tokens: TokenConfigInput): GlobalTokenConfig;
export function configure(
  componentName: string,
  strings: TemplateStringsArray | string,
  ...values: ReadonlyArray<unknown>
): ConfigRule;
export function configure(
  first: TokenConfigInput | string,
  strings?: TemplateStringsArray | string,
  ...values: ReadonlyArray<unknown>
): GlobalTokenConfig | ConfigRule {
  if (typeof first === "object" && first !== null) {
    return {
      __vuiKind: "tokenConfig",
      tokens: first
    };
  }
  const scssBody =
    typeof strings === "string"
      ? strings
      : strings
        ? css(strings, ...values)
        : "";
  return {
    __vuiKind: "componentConfig",
    componentName: first,
    scssBody
  };
}

function createCompileTimeTag<T extends ElementType>(_tag: T): StyledTag<T> {
  const builder = (<S extends object = Record<never, never>>(
    _strings: TemplateStringsArray,
    ..._values: ReadonlyArray<StyleChunk<S>>
  ): StyledComponent<T, S> => {
    const stub = (() => {
      throw new Error(
        "VUI000: @susanbdev/styled templates must be compiled via @susanbdev/styled-compiler"
      );
    }) as unknown as StyledComponent<T, S>;
    return stub;
  }) as StyledTag<T>;

  builder.attrs = <A extends Partial<SafeDomProps<T>>>(_defaultAttrs: A) => {
    return <S extends object = Record<never, never>>(
      _strings: TemplateStringsArray,
      ..._values: ReadonlyArray<StyleChunk<S>>
    ): StyledComponent<T, S> => {
      const stub = (() => {
        throw new Error(
          "VUI000: @susanbdev/styled templates must be compiled via @susanbdev/styled-compiler"
        );
      }) as unknown as StyledComponent<T, S>;
      return stub;
    };
  };

  return builder;
}

function createStyledFactory(): StyledFactory {
  const fn = (<BaseProps extends object>(
    _base: (props: BaseProps) => JSX.Element
  ) => {
    return <S extends object = Record<never, never>>(
      _strings: TemplateStringsArray,
      ..._values: ReadonlyArray<StyleChunk<S>>
    ) => {
      return (() => {
        throw new Error(
          "VUI000: @susanbdev/styled templates must be compiled via @susanbdev/styled-compiler"
        );
      }) as unknown as (props: Omit<BaseProps, keyof S> & S) => JSX.Element;
    };
  }) as unknown as Record<string, unknown>;

  for (const tag of HTML_TAGS) {
    fn[tag] = createCompileTimeTag(tag);
  }
  return fn as unknown as StyledFactory;
}

export const styled: StyledFactory = createStyledFactory();
