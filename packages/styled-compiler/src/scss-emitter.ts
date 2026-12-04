import { GLOBAL_FOUNDATIONS } from "../../styled/src/globals.ts";
import type { GlobalStyleBlock } from "../../styled/src/index.ts";
import { THEME_PRESETS, TOKEN_LIST } from "../../styled/src/tokens.ts";
import { toKebab } from "./ast-pass.ts";
import type { ComponentAst, FragmentAst } from "./ast-pass.ts";

export interface ScssBundle {
  readonly files: Readonly<Record<string, string>>;
  readonly componentPartials: readonly string[];
}

export const CASCADE_LAYER_DECLARATION =
  "@layer vui.reset, vui.tokens, vui.typography, vui.grid, vui.components, vui.transitions, vui.utilities;";

function emitGlobalBlockScss(
  block: GlobalStyleBlock,
  options: { includeLayerOrder?: boolean } = {}
): string {
  const varsHeader = (block.scssVars ?? [])
    .map((v) => `$${v.name}: ${v.defaultValue} !default;`)
    .join("\n");
  const prefixParts = ['@use "./variables" as *;'];
  if (varsHeader) prefixParts.push(varsHeader);
  if (options.includeLayerOrder) prefixParts.push(CASCADE_LAYER_DECLARATION);
  return `${prefixParts.join("\n\n")}

@layer vui.${block.layer} {
${indentLines(block.cssText, 2)}
}
`;
}

export function emitVariablesScss(): string {
  return (
    TOKEN_LIST.map(
      (entry) => `$${entry.scssVar}: ${entry.lightValue} !default;`
    ).join("\n") + "\n"
  );
}

export function emitTokensScss(): string {
  const lightCustomProps = TOKEN_LIST.map(
    (entry) => `    ${entry.cssVar}: #{$${entry.scssVar}};`
  ).join("\n");

  const darkCustomProps = TOKEN_LIST.filter(
    (entry) => entry.darkValue !== entry.lightValue
  )
    .map((entry) => `    ${entry.cssVar}: ${entry.darkValue};`)
    .join("\n");

  const presetBlocks = THEME_PRESETS.filter(
    (preset) => Object.keys(preset.overrides).length > 0
  )
    .map((preset) => {
      const propLines = Object.entries(preset.overrides)
        .map(([k, v]) => `    ${k}: ${v};`)
        .join("\n");
      const baseScheme =
        preset.colorScheme === "dark"
          ? `${darkCustomProps}\n${propLines}`
          : propLines;
      return `  [data-theme="${preset.id}"] {\n    color-scheme: ${preset.colorScheme};\n${baseScheme}\n  }`;
    })
    .join("\n\n");

  return `@use "./variables" as *;

@layer vui.tokens {
  :root,
  [data-theme="light"],
  [data-theme="verdant"] {
    color-scheme: light;
${lightCustomProps}
  }

  [data-theme="dark"] {
    color-scheme: dark;
${darkCustomProps}
  }

${presetBlocks}
}
`;
}

export function emitResetScss(): string {
  return emitGlobalBlockScss(GLOBAL_FOUNDATIONS.reset, {
    includeLayerOrder: true
  });
}

export function emitMixinsScss(): string {
  return `@forward "./reset";\n`;
}

export function emitTypographyScss(): string {
  return emitGlobalBlockScss(GLOBAL_FOUNDATIONS.typography);
}

export function emitGridScss(): string {
  return emitGlobalBlockScss(GLOBAL_FOUNDATIONS.grid);
}

export function emitTransitionsScss(): string {
  return emitGlobalBlockScss(GLOBAL_FOUNDATIONS.motion);
}

export function emitUtilitiesScss(): string {
  return emitGlobalBlockScss(GLOBAL_FOUNDATIONS.utilities);
}

export function emitComponentScss(
  comp: ComponentAst,
  emittedFragments?: Set<string>
): string {
  const compKebab = toKebab(comp.name);
  const varHeader = comp.mintedVars
    .map((mv) => `$${mv.name}: ${mv.defaultExpr} !default;`)
    .join("\n");

  const fragmentBlocks: string[] = [];
  const frags: readonly FragmentAst[] = comp.fragments ?? [];
  for (const frag of frags) {
    if (emittedFragments?.has(frag.className)) continue;
    emittedFragments?.add(frag.className);
    if (frag.cssBody.trim().length > 0) {
      fragmentBlocks.push(
        `  .${frag.className} {\n${indentLines(frag.cssBody, 4)}\n  }`
      );
    }
  }

  const ruleBlocks: string[] = [];
  for (const rule of comp.propRules) {
    if (rule.fragmentClass || rule.importedIdent) {
      continue;
    }
    if (rule.cssBody.trim().length === 0) {
      continue;
    }
    if (
      typeof rule.matchValue === "string" &&
      !/^[A-Za-z0-9_-]+$/.test(rule.matchValue)
    ) {
      throw new Error(
        `VUI001: Unsafe union matchValue '${rule.matchValue}' on ${comp.name}.${rule.prop}`
      );
    }
    const modClass =
      rule.matchValue === true
        ? `.vui-${compKebab}--${toKebab(rule.prop)}`
        : rule.matchValue === false
          ? `.vui-${compKebab}--not-${toKebab(rule.prop)}`
          : `.vui-${compKebab}--${toKebab(rule.prop)}-${rule.matchValue}`;
    ruleBlocks.push(`  ${modClass} {\n${indentLines(rule.cssBody, 4)}\n  }`);
  }

  for (const cr of comp.compoundRules ?? []) {
    if (cr.fragmentClass || cr.cssBody.trim().length === 0) continue;
    const compoundSel = cr.conditions
      .map((c) =>
        c.matchValue === true
          ? `.vui-${compKebab}--${toKebab(c.prop)}`
          : c.matchValue === false
            ? `:not(.vui-${compKebab}--${toKebab(c.prop)})`
            : `.vui-${compKebab}--${toKebab(c.prop)}-${c.matchValue}`
      )
      .join("");
    ruleBlocks.push(
      `  .vui-${compKebab}${compoundSel} {\n${indentLines(cr.cssBody, 4)}\n  }`
    );
  }

  const baseBlock =
    comp.baseCss.trim().length > 0
      ? `  .vui-${compKebab} {\n${indentLines(comp.baseCss, 4)}\n  }`
      : "";

  const extraSpacerRules =
    comp.name === "VirtualSpacer"
      ? Array.from({ length: 18 }, (_, b) =>
          b === 0
            ? `  [data-bit="0"] { height: $RowHeight; }`
            : `  [data-bit="${b}"] { height: $RowHeight * ${2 ** b}; }`
        ).join("\n")
      : "";

  const allBlocks = [
    baseBlock,
    extraSpacerRules,
    ...fragmentBlocks,
    ...ruleBlocks
  ].filter((s) => s.length > 0);

  const rowHeightHeader =
    comp.name === "VirtualSpacer" ? "$RowHeight: 36px !default;\n" : "";
  const combinedVars = [rowHeightHeader, varHeader]
    .filter((s) => s.length > 0)
    .join("\n");
  const prefix = combinedVars ? `${combinedVars}\n\n` : "";

  return `@use "../variables" as *;

${prefix}@layer vui.components {
${allBlocks.join("\n\n")}
}
`;
}

export function emitScssBundle(components: readonly ComponentAst[]): ScssBundle {
  const files: Record<string, string> = {
    "_variables.scss": emitVariablesScss(),
    "_reset.scss": emitResetScss(),
    "_mixins.scss": emitMixinsScss(),
    "_tokens.scss": emitTokensScss(),
    "_typography.scss": emitTypographyScss(),
    "_grid.scss": emitGridScss(),
    "_transitions.scss": emitTransitionsScss(),
    "_utilities.scss": emitUtilitiesScss()
  };

  const componentPartials: string[] = [];
  const seenNames = new Set<string>();
  const emittedFragments = new Set<string>();

  for (const comp of components) {
    if (seenNames.has(comp.name)) continue;
    seenNames.add(comp.name);
    if (
      (comp.name === "Container" ||
        comp.name === "Row" ||
        comp.name === "Col") &&
      comp.baseCss.trim().length === 0 &&
      comp.propRules.length === 0
    ) {
      continue;
    }
    const kebab = toKebab(comp.name);
    const relPath = `components/_${kebab}.scss`;
    files[relPath] = emitComponentScss(comp, emittedFragments);
    componentPartials.push(relPath);
  }

  const forwardStatements = [
    '@forward "./variables";',
    '@forward "./reset";',
    '@forward "./tokens";',
    '@forward "./typography";',
    '@forward "./grid";',
    ...componentPartials.map(
      (p) =>
        `@forward "./${p.replace("components/_", "components/").replace(/\.scss$/, "")}";`
    ),
    '@forward "./transitions";',
    '@forward "./utilities";'
  ].join("\n");

  files["index.scss"] = `${forwardStatements}\n`;

  return { files, componentPartials };
}

function indentLines(text: string, spaces: number): string {
  const pad = " ".repeat(spaces);
  return text
    .trim()
    .split("\n")
    .map((line) => (line.trim().length > 0 ? `${pad}${line.trim()}` : ""))
    .filter((l) => l.length > 0)
    .join("\n");
}
