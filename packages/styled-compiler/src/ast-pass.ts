import crypto from "node:crypto";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";
import ts from "typescript";
import { TOKEN_LIST, t as TOKEN_REF } from "../../styled/src/tokens.ts";

export interface Diagnostic {
  readonly code: string;
  readonly message: string;
  readonly fix?: string;
  readonly line?: number;
}

export interface PropDomain {
  readonly name: string;
  readonly kind: "boolean" | "union";
  readonly values: readonly string[];
  readonly defaultValue?: string | boolean;
}

export interface PropRule {
  readonly prop: string;
  readonly matchValue: string | boolean;
  readonly cssBody: string;
  readonly fragmentClass?: string;
  readonly importedIdent?: string;
}

export interface CompoundCondition {
  readonly prop: string;
  readonly matchValue: string | boolean;
}

export interface CompoundRule {
  readonly conditions: readonly CompoundCondition[];
  readonly cssBody: string;
  readonly fragmentClass?: string;
}

export interface FragmentAst {
  readonly name: string;
  readonly className: string;
  readonly cssBody: string;
  readonly shared: boolean;
  readonly exported: boolean;
  readonly ownerModule: string;
}

export interface MintedVar {
  readonly name: string;
  readonly defaultExpr: string;
  readonly cssProp: string;
}

export interface ComponentAst {
  readonly name: string;
  readonly tag: string;
  readonly baseComponent?: string;
  readonly externalBase?: boolean;
  readonly exported: boolean;
  readonly sourceModule: string;
  readonly attrs: Readonly<Record<string, string | boolean | number>>;
  readonly props: readonly PropDomain[];
  readonly baseCss: string;
  readonly baseFragmentClasses?: readonly string[];
  readonly propRules: readonly PropRule[];
  readonly compoundRules?: readonly CompoundRule[];
  readonly fragments?: readonly FragmentAst[];
  readonly mintedVars: readonly MintedVar[];
}

export interface CompiledModule {
  readonly esmCode: string;
  readonly components: readonly ComponentAst[];
  readonly fragments: readonly FragmentAst[];
  readonly diagnostics: readonly Diagnostic[];
  readonly perComponentEsm: Readonly<Record<string, string>>;
  readonly cacheKey?: string;
}

const TOKEN_EXPR_MAP: Readonly<Record<string, string>> = buildTokenExprMap();

function buildTokenExprMap(): Record<string, string> {
  const map: Record<string, string> = {};
  const cssVarByValue = new Map<string, string>();
  for (const entry of TOKEN_LIST) {
    const useCssVar =
      entry.domain === "color" ||
      entry.domain === "focus" ||
      entry.domain === "state" ||
      entry.domain === "font" ||
      entry.domain === "fontSize" ||
      entry.domain === "fontWeight" ||
      entry.domain === "lineHeight" ||
      entry.domain === "letterSpacing" ||
      entry.domain === "shadow" ||
      entry.domain === "zIndex" ||
      entry.domain === "motion" ||
      entry.domain === "ease";
    const scssExpr = useCssVar ? `var(${entry.cssVar})` : `$${entry.scssVar}`;
    cssVarByValue.set(`var(${entry.cssVar})`, scssExpr);
    const parts = entry.path.split(".");
    const last = parts[parts.length - 1] ?? "";
    if (/^[0-9]/.test(last)) {
      const prefix = parts.slice(0, -1).join(".");
      map[`t.${prefix}[${last}]`] = scssExpr;
      map[`t.${prefix}["${last}"]`] = scssExpr;
      map[`t.${prefix}['${last}']`] = scssExpr;
      map[`t.${entry.path}`] = scssExpr;
    } else {
      map[`t.${entry.path}`] = scssExpr;
    }
  }
  for (const [key, val] of Object.entries(TOKEN_REF)) {
    if (typeof val === "string") {
      const hit = cssVarByValue.get(val);
      map[`t.${key}`] = hit ?? val;
    }
  }
  return map;
}

const BREAKPOINT_MIN: Readonly<Record<string, string>> = {
  sm: "576px",
  md: "768px",
  lg: "992px",
  xl: "1200px",
  xxl: "1400px"
};

function cleanModuleStem(moduleName: string): string {
  const base = path.basename(moduleName).replace(/\.(tsx|ts|jsx|js)$/, "");
  return base || "module";
}

function lineAtOffset(source: string, idx: number): number {
  let line = 1;
  const end = Math.min(idx, source.length);
  for (let i = 0; i < end; i += 1) {
    if (source.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function findJsxOpeningTagEnd(source: string, startIdx: number): number {
  let braceDepth = 0;
  let quote: string | null = null;
  for (let i = startIdx; i < source.length; i += 1) {
    const ch = source[i]!;
    if (quote) {
      if (ch === quote) {
        let bs = 0;
        let k = i;
        while (k > 0 && source[k - 1] === "\\") {
          bs += 1;
          k -= 1;
        }
        if ((bs & 1) === 0) quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
    } else if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (ch === ">" && braceDepth === 0) {
      return i;
    }
  }
  return -1;
}

export function auditSourceLaws(
  source: string,
  options: { isUiPackage?: boolean; filePath?: string } = {}
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const lines = source.split("\n");
  const vecOpen = "<" + "svg";
  const vecPath = "<" + "path";
  const vecExt = "." + "svg";
  const vecMime = "image/" + "svg+xml";

  const fp = options.filePath ?? "";
  const allowDomSyncEffect =
    fp === "overlay" ||
    fp === "canvas" ||
    fp.endsWith("/overlay.tsx") ||
    fp.endsWith("\\overlay.tsx") ||
    fp === "overlay.tsx" ||
    fp.endsWith("/canvas.tsx") ||
    fp.endsWith("\\canvas.tsx") ||
    fp === "canvas.tsx";

  const bannedHooks = [
    "useState",
    "useReducer",
    "useContext",
    "createContext",
    "useSyncExternalStore",
    "useLayoutEffect",
    "useInsertionEffect",
    "useRef",
    "useImperativeHandle",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "BroadcastChannel",
    "setTimeout",
    "setInterval",
    "sendBeacon"
  ];
  const bannedAliases = ["onPress", "isDisabled", "onValueChange", "asChild"];
  const bannedSuffixes =
    /(?:[A-Z][A-Za-z0-9]*(?:Wrapper|Root|Contract|Manager|Helper|Util|Check)|[A-Z][A-Za-z0-9]+Container)\b/;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const lineNo = i + 1;

    for (let c = 0; c < line.length; c += 1) {
      const code = line.charCodeAt(c);
      if (code !== 9 && (code < 32 || code > 126)) {
        diagnostics.push({
          code: "VUI009",
          line: lineNo,
          message: `Non-ASCII or disallowed control character (0x${code.toString(16)}) in source.`,
          fix: "Replace non-ASCII punctuation or CR bytes with 7-bit printable LF ASCII."
        });
        break;
      }
    }

    const lower = line.toLowerCase();
    if (
      lower.includes(vecOpen) ||
      lower.includes(vecPath) ||
      lower.includes(vecExt) ||
      lower.includes(vecMime)
    ) {
      diagnostics.push({
        code: "VUI003",
        line: lineNo,
        message: "Disallowed vector element or vector asset reference detected (Law 5).",
        fix: 'Use <Icon name="..." /> (CSS geometry / WOFF2 glyph) or <CanvasStage />.'
      });
    }

    if (options.isUiPackage) {
      if (
        /\.\s*style\s*(?:\.|\[)/.test(line) ||
        /\.setAttribute\(\s*["'`]style["'`]/.test(line)
      ) {
        diagnostics.push({
          code: "VUI003",
          line: lineNo,
          message: "Disallowed DOM .style mutation or setAttribute('style') detected (Law 4).",
          fix: "Map visual state to typed finite style props or data-* attributes in static SCSS."
        });
      }

      for (const hook of bannedHooks) {
        const re = new RegExp(`\\b${hook}\\b`);
        if (re.test(line)) {
          diagnostics.push({
            code: "VUI002",
            line: lineNo,
            message: `Disallowed stateful or side-effectful API '${hook}' in packages/ui/src (Law 1).`,
            fix: "Accept controlled props and event callbacks from the parent caller."
          });
        }
      }

      if (!allowDomSyncEffect && /\buseEffect\b/.test(line)) {
        diagnostics.push({
          code: "VUI002",
          line: lineNo,
          message: "Disallowed 'useEffect' in stateless UI primitive (Law 1).",
          fix: "Keep primitives pure 1-in -> 1-out functions without side effects."
        });
      }

      if (
        /\[\s*["'`](?:fetch|sendBeacon)["'`]\s*\]/.test(line) ||
        /\.\s*(?:fetch|sendBeacon)\b/.test(line)
      ) {
        diagnostics.push({
          code: "VUI002",
          line: lineNo,
          message: "Disallowed network API property lookup in stateless UI primitive (Law 1).",
          fix: "Perform data fetching outside @susanbdev/ui and pass typed props/typed arrays."
        });
      }

      if (/\b(?:slots|slotClasses)\b/.test(line) || bannedSuffixes.test(line)) {
        diagnostics.push({
          code: "VUI005",
          line: lineNo,
          message:
            "Disallowed slots API or banned identifier suffix (*Wrapper/*Root/*Contract/*Container) (Law 2).",
          fix: "Compose explicit semantic elements directly using concise 1-2 word Domain Nouns."
        });
      }

      for (const alias of bannedAliases) {
        if (new RegExp(`\\b${alias}\\b`).test(line)) {
          diagnostics.push({
            code: "VUI006",
            line: lineNo,
            message: `Disallowed non-native prop alias '${alias}' (Section 9.1).`,
            fix: "Use standard native HTML prop names (onClick, disabled, onChange, open, onClose)."
          });
        }
      }

      if (/\bSpinner\b/.test(line)) {
        diagnostics.push({
          code: "VUI007",
          line: lineNo,
          message: "Disallowed disembodied Spinner component (Law 7 Conservation of UI Matter).",
          fix: "Use loading={true} on <Button>, <Card>, <Dialog>, <Shell>, or <Table>."
        });
      }
    }
  }

  if (options.isUiPackage) {
    const fetchRe = /\bfetch\s*(?:\(|`)/g;
    let fm: RegExpExecArray | null;
    while ((fm = fetchRe.exec(source)) !== null) {
      diagnostics.push({
        code: "VUI002",
        line: lineAtOffset(source, fm.index),
        message: "Disallowed network fetch() inside stateless UI primitive (Law 1).",
        fix: "Perform data fetching outside @susanbdev/ui and pass typed props/typed arrays."
      });
    }

    const styleAttrRe = /(?<![\w-])(?:style|dangerouslySetInnerHTML)\s*=\s*(?:\{|["'`])/g;
    let sm: RegExpExecArray | null;
    while ((sm = styleAttrRe.exec(source)) !== null) {
      diagnostics.push({
        code: "VUI003",
        line: lineAtOffset(source, sm.index),
        message: "Disallowed inline style or dangerouslySetInnerHTML attribute detected (Law 4).",
        fix: "Map visual state to typed finite style props or data-* attributes in static SCSS."
      });
    }
  }

  const iconOpenRe = /<IconButton(?=[\s/>])/g;
  let im: RegExpExecArray | null;
  while ((im = iconOpenRe.exec(source)) !== null) {
    const endIdx = findJsxOpeningTagEnd(source, im.index + "<IconButton".length);
    if (endIdx >= 0) {
      const fullTag = source.slice(im.index, endIdx + 1);
      if (!fullTag.includes("aria-label") && !fullTag.includes("{...")) {
        diagnostics.push({
          code: "VUI004",
          line: lineAtOffset(source, im.index),
          message: "Missing required 'aria-label' on <IconButton>.",
          fix: 'Provide an explicit accessible label: <IconButton aria-label="Close" />.'
        });
      }
      iconOpenRe.lastIndex = endIdx + 1;
    }
  }

  return diagnostics;
}

function parseInterfaceBodyToDomains(
  body: string,
  aliasMap: ReadonlyMap<string, string[]>
): PropDomain[] {
  const props: PropDomain[] = [];
  for (const rawLine of body.split(/[;\n]/)) {
    const line = rawLine.trim().replace(/,$/, "");
    if (!line || line.startsWith("//")) continue;
    const m = /^(?:readonly\s+)?(['"]?[A-Za-z0-9_-]+['"]?)\??\s*:\s*(.+)$/.exec(line);
    if (!m) continue;
    const propName = (m[1] ?? "").replace(/^['"]|['"]$/g, "");
    const typeExpr = (m[2] ?? "").trim();
    if (typeExpr === "boolean") {
      props.push({ name: propName, kind: "boolean", values: ["true", "false"] });
      continue;
    }
    const unionVals = parseFiniteTypeExpr(typeExpr, aliasMap);
    if (unionVals) {
      props.push({ name: propName, kind: "union", values: unionVals });
    } else {
      props.push({ name: propName, kind: "union", values: [] });
    }
  }
  return props;
}

export function parseTypeDomains(source: string): Map<string, PropDomain[]> {
  const result = new Map<string, PropDomain[]>();
  const aliasMap = new Map<string, string[]>();

  const typeAliasRe = /(?:export\s+)?type\s+([A-Za-z0-9_]+)\s*=\s*([^;]+);/g;
  let aliasMatch: RegExpExecArray | null;
  while ((aliasMatch = typeAliasRe.exec(source)) !== null) {
    const aliasName = aliasMatch[1] ?? "";
    const rhs = (aliasMatch[2] ?? "").trim();
    if (rhs.startsWith("{") && rhs.endsWith("}")) {
      result.set(aliasName, parseInterfaceBodyToDomains(rhs.slice(1, -1), aliasMap));
      continue;
    }
    const vals = parseFiniteTypeExpr(rhs, aliasMap);
    if (vals) {
      aliasMap.set(aliasName, vals);
    }
  }

  const ifaceRe = /(?:export\s+)?interface\s+([A-Za-z0-9_]+)\s*\{([\s\S]*?)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ifaceRe.exec(source)) !== null) {
    const ifaceName = match[1] ?? "";
    const body = match[2] ?? "";
    result.set(ifaceName, parseInterfaceBodyToDomains(body, aliasMap));
  }

  return result;
}

function parseFiniteTypeExpr(
  expr: string,
  aliasMap: ReadonlyMap<string, string[]>
): string[] | null {
  const parts = expr
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const values: string[] = [];
  for (const part of parts) {
    if (part === "undefined") continue;
    const strMatch = /^['"]([^'"]+)['"]$/.exec(part);
    if (strMatch?.[1] !== undefined) {
      values.push(strMatch[1]);
      continue;
    }
    if (/^\d+$/.test(part)) {
      values.push(part);
      continue;
    }
    const resolvedAlias = aliasMap.get(part);
    if (resolvedAlias) {
      values.push(...resolvedAlias);
      continue;
    }
    return null;
  }
  return values.length > 0 ? Array.from(new Set(values)) : null;
}

function parseImportedIdentifiers(source: string): {
  importedValues: Set<string>;
  importStatementsByIdent: Map<string, string>;
} {
  const importedValues = new Set<string>();
  const importStatementsByIdent = new Map<string, string>();
  const importRe =
    /^import\s+(?!type\b)([^;]+?)\s+from\s+(['"][^'"]+['"]);?$/gm;
  let m: RegExpExecArray | null;
  while ((m = importRe.exec(source)) !== null) {
    const clause = (m[1] ?? "").trim();
    const spec = m[2] ?? "";
    if (
      spec.includes("@susanbdev/styled") ||
      spec.includes("/styled/src/index.ts")
    ) {
      continue;
    }
    const fullLine = m[0];
    const namedMatch = /\{([^}]*)\}/.exec(clause);
    if (namedMatch?.[1]) {
      for (const item of namedMatch[1].split(",")) {
        const clean = item.trim();
        if (!clean || clean.startsWith("type ")) continue;
        const parts = clean.split(/\s+as\s+/);
        const local = (parts[1] ?? parts[0] ?? "").trim();
        if (local) {
          importedValues.add(local);
          importStatementsByIdent.set(
            local,
            `import { ${clean} } from ${spec};`
          );
        }
      }
    }
    const defaultPart = clause.replace(/\{[^}]*\}/, "").replace(/,/g, "").trim();
    if (defaultPart && !defaultPart.startsWith("*")) {
      importedValues.add(defaultPart);
      importStatementsByIdent.set(defaultPart, `import ${defaultPart} from ${spec};`);
    }
  }
  return { importedValues, importStatementsByIdent };
}

interface StyleMapEntry {
  readonly fragmentClass?: string;
  readonly importedIdent?: string;
  readonly cssBody?: string;
}

const moduleCompileCache = new Map<string, CompiledModule>();
const pathCacheKeys = new Map<string, string>();

export function clearCompileCache(filePath?: string): void {
  if (!filePath) {
    moduleCompileCache.clear();
    pathCacheKeys.clear();
    return;
  }
  const prev = pathCacheKeys.get(filePath);
  if (prev) {
    moduleCompileCache.delete(prev);
    pathCacheKeys.delete(filePath);
  }
}

export function compileModuleCached(
  source: string,
  moduleName: string,
  options: {
    isUiPackage?: boolean;
    filePath?: string;
    configOverrides?: ReadonlyMap<string, string>;
  } = {}
): CompiledModule {
  const overridePairs = options.configOverrides
    ? Array.from(options.configOverrides.entries()).sort(([a], [b]) =>
        a.localeCompare(b)
      )
    : [];
  const cacheKey = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        source,
        moduleName,
        isUiPackage: Boolean(options.isUiPackage),
        overrides: overridePairs
      })
    )
    .digest("hex");
  const hit = moduleCompileCache.get(cacheKey);
  if (hit) return hit;
  const compiled = compileModule(source, moduleName, options);
  const withKey: CompiledModule = { ...compiled, cacheKey };
  moduleCompileCache.set(cacheKey, withKey);
  if (options.filePath) {
    pathCacheKeys.set(options.filePath, cacheKey);
  }
  return withKey;
}

export function compileModule(
  source: string,
  moduleName: string,
  options: {
    isUiPackage?: boolean;
    filePath?: string;
    configOverrides?: ReadonlyMap<string, string>;
    emitPerComponentReexports?: boolean;
  } = {}
): CompiledModule {
  const diagnostics = auditSourceLaws(source, {
    isUiPackage: options.isUiPackage,
    filePath: options.filePath ?? moduleName
  });
  const typeDomains = parseTypeDomains(source);
  const { importedValues, importStatementsByIdent } = parseImportedIdentifiers(source);
  const modStem = cleanModuleStem(moduleName);
  const modNamespace = toKebab(modStem);

  const components: ComponentAst[] = [];
  const fragments: FragmentAst[] = [];
  const fragmentMap = new Map<string, FragmentAst>();
  const styleMaps = new Map<string, Record<string, StyleMapEntry>>();

  const localTags = new Map<
    string,
    {
      tag: string;
      className: string;
      attrs?: Readonly<Record<string, string | boolean | number>>;
    }
  >();

  const styledHeaderPattern =
    /(export\s+)?const\s+([A-Za-z0-9_]+)\s*=\s*styled(?:\.([a-z0-9]+)|\(\s*([A-Za-z0-9_]+)\s*\))(?:\.attrs\(\s*(\{[\s\S]*?\})\s*\))?(?:<(\{[\s\S]*?\}|[A-Za-z0-9_]+)>)?\s*`/g;

  const knownStyledNames = new Set<string>();
  let preScan: RegExpExecArray | null;
  while ((preScan = styledHeaderPattern.exec(source)) !== null) {
    if (preScan[2]) knownStyledNames.add(preScan[2]);
    const btIdx = preScan.index + preScan[0].length - 1;
    styledHeaderPattern.lastIndex = skipStringLiteral(source, btIdx);
  }
  styledHeaderPattern.lastIndex = 0;

  // Step 1: Extract top-level css`` and sharedCss("...")`` fragments
  const fragPattern =
    /(export\s+)?const\s+([A-Za-z0-9_]+)\s*=\s*(?:css|sharedCss\(\s*['"]([A-Za-z0-9_-]+)['"]\s*\))\s*`/g;
  let sourceAfterFrags = "";
  let fCursor = 0;
  let fm: RegExpExecArray | null;
  while ((fm = fragPattern.exec(source)) !== null) {
    sourceAfterFrags += source.slice(fCursor, fm.index);
    const btIdx = fm.index + fm[0].length - 1;
    const afterCloseBt = skipStringLiteral(source, btIdx);
    let stmtEnd = afterCloseBt;
    while (stmtEnd < source.length && /[ \t]/.test(source[stmtEnd] ?? "")) {
      stmtEnd += 1;
    }
    if (source[stmtEnd] === ";") stmtEnd += 1;
    fCursor = stmtEnd;
    fragPattern.lastIndex = stmtEnd;

    const isExported = Boolean(fm[1]);
    const fragName = fm[2] ?? "";
    const sharedExplicit = fm[3];
    const rawBody = source.slice(btIdx + 1, afterCloseBt - 1);

    // Verify fragment has no runtime function interpolations
    const resolvedBody = resolveStaticInterpolations(
      rawBody,
      knownStyledNames,
      fragmentMap,
      diagnostics,
      fragName,
      source,
      btIdx
    );

    const className = sharedExplicit
      ? `vui-shared--${toKebab(sharedExplicit)}`
      : `vui-${modNamespace}__${toKebab(fragName)}`;

    const fragAst: FragmentAst = {
      name: fragName,
      className,
      cssBody: resolvedBody,
      shared: Boolean(sharedExplicit),
      exported: isExported,
      ownerModule: modStem
    };
    fragments.push(fragAst);
    fragmentMap.set(fragName, fragAst);

    if (isExported) {
      sourceAfterFrags += `export const ${fragName} = ${JSON.stringify(className)};\n`;
    }
  }
  sourceAfterFrags += source.slice(fCursor);

  // Step 2: Extract static style map objects referencing fragments or inline css``
  const styleMapHeadRe = /const\s+([A-Za-z0-9_]+)(?:\s*:\s*[^={]+)?\s*=\s*\{/g;
  let sourceAfterMaps = "";
  let mCursor = 0;
  let smm: RegExpExecArray | null;
  while ((smm = styleMapHeadRe.exec(sourceAfterFrags)) !== null) {
    const mapName = smm[1] ?? "";
    const openBrace = smm.index + smm[0].length - 1;
    const closeBrace = findBalancedBrace(sourceAfterFrags, openBrace);
    if (closeBrace < 0) continue;
    const body = sourceAfterFrags.slice(openBrace + 1, closeBrace);
    const parsedEntries = tryParseStaticStyleMap(
      body,
      fragmentMap,
      importedValues,
      knownStyledNames
    );
    if (!parsedEntries) {
      continue;
    }
    let afterMap = closeBrace + 1;
    const asConstMatch = /^\s*as\s+const/.exec(sourceAfterFrags.slice(afterMap));
    if (asConstMatch) afterMap += asConstMatch[0].length;
    while (afterMap < sourceAfterFrags.length && /[ \t]/.test(sourceAfterFrags[afterMap] ?? "")) {
      afterMap += 1;
    }
    if (sourceAfterFrags[afterMap] === ";") afterMap += 1;
    sourceAfterMaps += sourceAfterFrags.slice(mCursor, smm.index);
    mCursor = afterMap;
    styleMapHeadRe.lastIndex = afterMap;
    styleMaps.set(mapName, parsedEntries);
  }
  sourceAfterMaps += sourceAfterFrags.slice(mCursor);

  // Step 3: Extract styled.<tag> and styled(Base) declarations
  let cursor = 0;
  let rewritten = "";
  let m: RegExpExecArray | null;
  styledHeaderPattern.lastIndex = 0;

  while ((m = styledHeaderPattern.exec(sourceAfterMaps)) !== null) {
    rewritten += sourceAfterMaps.slice(cursor, m.index);
    const openBacktickIdx = m.index + m[0].length - 1;
    const afterCloseBacktick = skipStringLiteral(sourceAfterMaps, openBacktickIdx);
    let stmtEnd = afterCloseBacktick;
    while (stmtEnd < sourceAfterMaps.length && /[ \t]/.test(sourceAfterMaps[stmtEnd] ?? "")) {
      stmtEnd += 1;
    }
    if (sourceAfterMaps[stmtEnd] === ";") stmtEnd += 1;
    cursor = stmtEnd;
    styledHeaderPattern.lastIndex = stmtEnd;

    const isExported = Boolean(m[1]);
    const compName = m[2] ?? "";
    const htmlTag = m[3] ?? "";
    const baseComp = m[4];
    const attrsRaw = m[5];
    const typeParam = m[6];
    const templateBody = sourceAfterMaps.slice(
      openBacktickIdx + 1,
      afterCloseBacktick - 1
    );

    const sameFileBase = baseComp
      ? components.find((c) => c.name === baseComp)
      : undefined;
    const externalBase = Boolean(baseComp && !sameFileBase);
    const resolvedTag = htmlTag || sameFileBase?.tag || "div";

    const attrs = attrsRaw ? parseSimpleObjectLiteral(attrsRaw) : {};
    const declaredDomains = typeParam
      ? typeParam.trim().startsWith("{")
        ? parseInterfaceBodyToDomains(typeParam.trim().slice(1, -1), new Map())
        : typeDomains.get(typeParam.trim()) ?? []
      : [];

    const rawProps: PropDomain[] = declaredDomains.map((pd) => {
      if (pd.kind !== "union") return pd;
      const safeVals: string[] = [];
      for (const v of pd.values) {
        if (!/^[A-Za-z0-9_-]+$/.test(v)) {
          diagnostics.push({
            code: "VUI001",
            line: lineAtOffset(sourceAfterMaps, m!.index),
            message: `Unsafe union prop literal '${v}' on ${compName}.${pd.name}; must match /^[A-Za-z0-9_-]+$/.`,
            fix: "Restrict style union values to alphanumeric, '-', and '_' characters."
          });
        } else {
          safeVals.push(v);
        }
      }
      return { ...pd, values: safeVals };
    });

    const parsed = evaluateStyledTemplate(
      compName,
      templateBody,
      rawProps,
      knownStyledNames,
      fragmentMap,
      styleMaps,
      importedValues,
      diagnostics,
      sourceAfterMaps,
      openBacktickIdx + 1
    );

    const boxTarget =
      !isExported && compName.endsWith("Box")
        ? compName.slice(0, -3)
        : undefined;
    const backsExportedComp =
      boxTarget !== undefined &&
      new RegExp(`export\\s+(?:function|const)\\s+${boxTarget}\\b`).test(
        sourceAfterMaps
      );
    const effectiveName = backsExportedComp && boxTarget ? boxTarget : compName;

    const extraConfig = options.configOverrides?.get(effectiveName);
    const mergedCss = extraConfig
      ? `${parsed.baseCss}\n${resolveStaticInterpolations(extraConfig, knownStyledNames, fragmentMap, diagnostics, effectiveName, sourceAfterMaps, m.index)}`
      : parsed.baseCss;

    const minted =
      isExported || backsExportedComp
        ? mintDefaultVariables(effectiveName, mergedCss)
        : [];

    const compAst: ComponentAst = {
      name: effectiveName,
      tag: resolvedTag,
      baseComponent: baseComp,
      externalBase,
      exported: isExported,
      sourceModule: modStem,
      attrs,
      props: parsed.inferredProps.filter((p) => p.values.length > 0),
      baseCss: applyMintedVariables(effectiveName, mergedCss, minted),
      baseFragmentClasses: parsed.baseFragmentClasses,
      propRules: parsed.propRules,
      compoundRules: parsed.compoundRules,
      fragments: fragments.length > 0 ? fragments : undefined,
      mintedVars: minted
    };
    components.push(compAst);

    const rootClass = [
      `vui-${toKebab(effectiveName)}`,
      ...parsed.baseFragmentClasses
    ].join(" ");

    if (!isExported) {
      localTags.set(compName, {
        tag: resolvedTag,
        className: rootClass,
        attrs
      });
    } else if (options.emitPerComponentReexports) {
      rewritten += `import { ${compAst.name} } from "./${modStem}/${compAst.name}.js";\nexport { ${compAst.name} };\n`;
    } else {
      rewritten += generateComponentTs(compAst, components);
    }
  }
  rewritten += sourceAfterMaps.slice(cursor);

  // Erase @susanbdev/styled imports completely so 0 B style runtime remains
  rewritten = rewritten.replace(
    /import\s+(?:type\s+)?\{[^}]*\}\s+from\s+["']@susanbdev\/styled["'];?\n?/g,
    ""
  );
  rewritten = rewritten.replace(
    /import\s+(?:type\s+)?\{[^}]*\}\s+from\s+["']\.\.\/\.\.\/styled\/src\/index\.ts["'];?\n?/g,
    ""
  );
  rewritten = rewritten.replace(
    /\bconfigure\s*\(\s*['"][A-Za-z0-9_]+['"]\s*,\s*`[\s\S]*?`\s*\);?/g,
    ""
  );
  rewritten = rewritten.replace(
    /\bconfigure\s*\(\s*\{/g,
    '((tokens: unknown) => ({ __vuiKind: "tokenConfig" as const, tokens }))({'
  );

  const loweredTs = transformJsxToRuntimeCalls(rewritten, localTags);
  const strippedJs = stripTypeScriptTypes(loweredTs, { mode: "strip" });
  const end = readDirectiveEnd(strippedJs);
  const prologue = end ? strippedJs.slice(0, end).trim() + "\n" : "";
  const cleanedEsm = finalizeEsmImports(strippedJs.slice(end), prologue);

  const perComponentEsm: Record<string, string> = {};
  for (const comp of components) {
    if (!comp.exported) continue;
    const neededImports = collectComponentImports(comp, importStatementsByIdent);
    const singleTs = `${neededImports}${generateComponentTs(comp, components)}`;
    const singleLowered = transformJsxToRuntimeCalls(singleTs, localTags);
    const singleJs = finalizeEsmImports(
      stripTypeScriptTypes(singleLowered, { mode: "strip" }), prologue
    );
    perComponentEsm[comp.name] = singleJs;
  }

  return {
    esmCode: cleanedEsm,
    components,
    fragments,
    diagnostics,
    perComponentEsm
  };
}

function collectComponentImports(
  comp: ComponentAst,
  importStatementsByIdent: ReadonlyMap<string, string>
): string {
  const lines = new Set<string>();
  if (comp.externalBase && comp.baseComponent) {
    const stmt = importStatementsByIdent.get(comp.baseComponent);
    if (stmt) lines.add(stmt);
  }
  for (const rule of comp.propRules) {
    if (rule.importedIdent) {
      const stmt = importStatementsByIdent.get(rule.importedIdent);
      if (stmt) lines.add(stmt);
    }
  }
  return lines.size > 0 ? Array.from(lines).join("\n") + "\n" : "";
}

function tryParseStaticStyleMap(
  body: string,
  fragmentMap: ReadonlyMap<string, FragmentAst>,
  importedValues: ReadonlySet<string>,
  knownStyled: ReadonlySet<string>
): Record<string, StyleMapEntry> | null {
  const entries: Record<string, StyleMapEntry> = {};
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i] ?? "")) i += 1;
    if (i >= body.length) break;
    const keyMatch = /^(['"]?[A-Za-z0-9_-]+['"]?)\s*:/.exec(body.slice(i));
    if (!keyMatch) return null;
    const rawKey = (keyMatch[1] ?? "").replace(/^['"]|['"]$/g, "");
    i += keyMatch[0].length;
    while (i < body.length && /\s/.test(body[i] ?? "")) i += 1;

    if (body.slice(i).startsWith("css`")) {
      const btStart = i + 3;
      const btEnd = skipStringLiteral(body, btStart);
      const cssRaw = body.slice(btStart + 1, btEnd - 1);
      entries[rawKey] = {
        cssBody: resolveStaticInterpolations(cssRaw, knownStyled, fragmentMap)
      };
      i = btEnd;
      continue;
    }

    const identMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)/.exec(body.slice(i));
    if (identMatch?.[1]) {
      const ident = identMatch[1];
      const frag = fragmentMap.get(ident);
      if (frag) {
        entries[rawKey] = { fragmentClass: frag.className };
        i += ident.length;
        continue;
      }
      if (importedValues.has(ident)) {
        entries[rawKey] = { importedIdent: ident };
        i += ident.length;
        continue;
      }
    }
    return null;
  }
  return Object.keys(entries).length > 0 ? entries : null;
}

function parseSimpleObjectLiteral(
  raw: string
): Record<string, string | boolean | number> {
  const out: Record<string, string | boolean | number> = {};
  const inner = raw.trim().replace(/^\{|\}$/g, "");
  for (const part of inner.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon < 0) continue;
    const k = trimmed
      .slice(0, colon)
      .trim()
      .replace(/^['"]|['"]$/g, "");
    const v = trimmed.slice(colon + 1).trim();
    if (v === "true") out[k] = true;
    else if (v === "false") out[k] = false;
    else if (/^-?\d+(\.\d+)?$/.test(v)) out[k] = Number(v);
    else out[k] = v.replace(/^['"]|['"]$/g, "");
  }
  return out;
}

interface ResolvedTarget {
  readonly kind: "css" | "fragment" | "imported" | "empty";
  readonly cssBody?: string;
  readonly fragmentClass?: string;
  readonly importedIdent?: string;
}

function resolveStyleTarget(
  rawTarget: string,
  knownStyled: ReadonlySet<string>,
  fragmentMap: ReadonlyMap<string, FragmentAst>,
  importedValues: ReadonlySet<string>,
  diagnostics: Diagnostic[],
  compName: string,
  source: string,
  offset: number
): ResolvedTarget | null {
  const trimmed = rawTarget.trim();
  if (
    trimmed === '""' ||
    trimmed === "''" ||
    trimmed === "``" ||
    trimmed === "false" ||
    trimmed === "null" ||
    trimmed === "undefined"
  ) {
    return { kind: "empty" };
  }
  const cssMatch = /^css`([\s\S]*?)`$/.exec(trimmed);
  if (cssMatch) {
    const body = resolveStaticInterpolations(
      cssMatch[1] ?? "",
      knownStyled,
      fragmentMap,
      diagnostics,
      compName,
      source,
      offset
    );
    return { kind: "css", cssBody: body };
  }
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(trimmed)) {
    const localFrag = fragmentMap.get(trimmed);
    if (localFrag) {
      return { kind: "fragment", fragmentClass: localFrag.className };
    }
    if (importedValues.has(trimmed)) {
      return { kind: "imported", importedIdent: trimmed };
    }
  }
  return null;
}

function normalizeArrowExpr(expr: string): { param: string; body: string } | null {
  const arrowIdx = findTopLevelArrow(expr);
  if (arrowIdx < 0) return null;
  const rawParam = expr.slice(0, arrowIdx).trim();
  let body = expr.slice(arrowIdx + 2).trim();
  if (body.startsWith("(") && body.endsWith(")") && findBalancedParen(body, 0) === body.length - 1) {
    body = body.slice(1, -1).trim();
  }

  // Simple identifier param: p => ... or (p) => ...
  const simpleParam = /^\(?([A-Za-z_$][A-Za-z0-9_$]*)\)?$/.exec(rawParam);
  if (simpleParam?.[1]) {
    return { param: simpleParam[1], body };
  }

  // Destructured object param: ({ destructive, variant }) => ...
  const destructMatch = /^\(\s*\{([^}]*)\}\s*(?::[^)]*)?\)$/.exec(rawParam);
  if (destructMatch?.[1] !== undefined) {
    const names: string[] = [];
    for (const part of destructMatch[1].split(",")) {
      const clean = part.split("=")[0]?.split(":")[0]?.trim() ?? "";
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(clean)) {
        names.push(clean);
      }
    }
    let normalizedBody = body;
    for (const name of names) {
      normalizedBody = normalizedBody.replace(
        new RegExp(`(?<![.\\w$])${name}\\b`, "g"),
        `__p.${name}`
      );
    }
    return { param: "__p", body: normalizedBody };
  }

  return null;
}

function findTopLevelArrow(expr: string): number {
  let paren = 0;
  let brace = 0;
  let quote: string | null = null;
  for (let i = 0; i < expr.length - 1; i += 1) {
    const ch = expr[i]!;
    if (quote) {
      if (ch === quote && isUnescapedAt(expr, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "=" && expr[i + 1] === ">" && paren === 0 && brace === 0) {
      return i;
    }
  }
  return -1;
}

function findBalancedParen(code: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < code.length; i += 1) {
    const ch = code[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skipStringLiteral(code, i) - 1;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelOperator(expr: string, op: "&&" | "?" | ":"): string[] {
  const parts: string[] = [];
  let start = 0;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skipStringLiteral(expr, i) - 1;
      continue;
    }
    if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (paren === 0 && brace === 0 && bracket === 0) {
      if (op === "&&" && ch === "&" && expr[i + 1] === "&") {
        parts.push(expr.slice(start, i).trim());
        i += 1;
        start = i + 1;
      } else if (op === "?" && ch === "?" && expr[i + 1] !== "." && expr[i + 1] !== "?") {
        parts.push(expr.slice(start, i).trim());
        parts.push(expr.slice(i + 1).trim());
        return parts;
      } else if (op === ":" && ch === ":") {
        parts.push(expr.slice(start, i).trim());
        parts.push(expr.slice(i + 1).trim());
        return parts;
      }
    }
  }
  parts.push(expr.slice(start).trim());
  return parts;
}

function parseSingleCondition(
  condRaw: string,
  param: string
): { prop: string; matchValue: string | boolean } | null {
  const clean = condRaw.trim();
  const eqMatch = new RegExp(
    `^${param}\\.([A-Za-z0-9_]+)\\s*===\\s*(['"][^'"]+['"]|\\d+|true|false)$`
  ).exec(clean);
  if (eqMatch) {
    const prop = eqMatch[1] ?? "";
    const rhs = eqMatch[2] ?? "";
    if (rhs === "true") return { prop, matchValue: true };
    if (rhs === "false") return { prop, matchValue: false };
    return { prop, matchValue: rhs.replace(/^['"]|['"]$/g, "") };
  }
  const negBool = new RegExp(`^!${param}\\.([A-Za-z0-9_]+)$`).exec(clean);
  if (negBool?.[1]) {
    return { prop: negBool[1], matchValue: false };
  }
  const posBool = new RegExp(`^${param}\\.([A-Za-z0-9_]+)$`).exec(clean);
  if (posBool?.[1]) {
    return { prop: posBool[1], matchValue: true };
  }
  return null;
}

function evaluateStyledTemplate(
  compName: string,
  template: string,
  props: readonly PropDomain[],
  knownStyled: ReadonlySet<string>,
  fragmentMap: ReadonlyMap<string, FragmentAst>,
  styleMaps: ReadonlyMap<string, Record<string, StyleMapEntry>>,
  importedValues: ReadonlySet<string>,
  diagnostics: Diagnostic[],
  source: string,
  templateStartOffset: number
): {
  baseCss: string;
  baseFragmentClasses: string[];
  propRules: PropRule[];
  compoundRules: CompoundRule[];
  inferredProps: PropDomain[];
} {
  const propMap = new Map<string, PropDomain>();
  for (const p of props) propMap.set(p.name, p);

  const propRules: PropRule[] = [];
  const compoundRules: CompoundRule[] = [];
  const baseFragmentClasses: string[] = [];
  let baseCss = "";
  let i = 0;

  const ensureDomainForCondition = (
    cond: { prop: string; matchValue: string | boolean },
    allowInferBoolean: boolean,
    exprOffset: number
  ): boolean => {
    const existing = propMap.get(cond.prop);
    if (typeof cond.matchValue === "boolean") {
      if (!existing) {
        if (allowInferBoolean) {
          propMap.set(cond.prop, {
            name: cond.prop,
            kind: "boolean",
            values: ["true", "false"]
          });
          return true;
        }
        diagnostics.push({
          code: "VUI001",
          line: lineAtOffset(source, exprOffset),
          message: `Boolean style interpolation '${cond.prop}' on ${compName} requires '${cond.prop}?: boolean'.`,
          fix: `Declare '${cond.prop}?: boolean' on ${compName}'s style props interface.`
        });
        return false;
      }
      if (existing.kind !== "boolean") {
        diagnostics.push({
          code: "VUI001",
          line: lineAtOffset(source, exprOffset),
          message: `Boolean style interpolation '${cond.prop}' on ${compName} requires '${cond.prop}?: boolean'.`,
          fix: `Declare '${cond.prop}?: boolean' on ${compName}'s style props interface.`
        });
        return false;
      }
      return true;
    }

    const rawVal = cond.matchValue;
    if (!/^[A-Za-z0-9_-]+$/.test(rawVal)) {
      diagnostics.push({
        code: "VUI001",
        line: lineAtOffset(source, exprOffset),
        message: `Unsafe union matchValue '${rawVal}' on ${compName}.${cond.prop}; must match /^[A-Za-z0-9_-]+$/.`,
        fix: "Use only safe alphanumeric, '-', or '_' tokens in style union predicates."
      });
      return false;
    }
    if (!existing || existing.values.length === 0 || !existing.values.includes(rawVal)) {
      diagnostics.push({
        code: "VUI001",
        line: lineAtOffset(source, exprOffset),
        message: `Style prop '${cond.prop}' on ${compName} must have a finite union type including '${rawVal}'.`,
        fix: `Declare '${cond.prop}?: ${JSON.stringify(rawVal)} | ...' on ${compName}'s style props interface.`
      });
      return false;
    }
    return true;
  };

  const pushRuleFromTarget = (
    cond: { prop: string; matchValue: string | boolean },
    target: ResolvedTarget
  ) => {
    if (target.kind === "empty") return;
    if (target.kind === "css") {
      propRules.push({
        prop: cond.prop,
        matchValue: cond.matchValue,
        cssBody: target.cssBody ?? ""
      });
    } else if (target.kind === "fragment") {
      propRules.push({
        prop: cond.prop,
        matchValue: cond.matchValue,
        cssBody: "",
        fragmentClass: target.fragmentClass
      });
    } else if (target.kind === "imported") {
      propRules.push({
        prop: cond.prop,
        matchValue: cond.matchValue,
        cssBody: "",
        importedIdent: target.importedIdent
      });
    }
  };

  while (i < template.length) {
    const start = template.indexOf("${", i);
    if (start < 0) {
      baseCss += template.slice(i);
      break;
    }
    const beforeSlice = template.slice(i, start);
    baseCss += beforeSlice;
    const end = findTemplateExprEnd(template, start + 2);
    const expr = template.slice(start + 2, end).trim();
    const exprOffset = templateStartOffset + start;
    i = end + 1;

    if (TOKEN_EXPR_MAP[expr]) {
      baseCss += TOKEN_EXPR_MAP[expr];
      continue;
    }

    if (knownStyled.has(expr)) {
      baseCss += `.vui-${toKebab(expr)}`;
      continue;
    }

    const staticFrag = fragmentMap.get(expr);
    if (staticFrag) {
      baseFragmentClasses.push(staticFrag.className);
      continue;
    }

    const mediaMatch =
      /^media\.(motionAllowed|reducedMotion|forcedColors|light|dark|up\(['"]([a-z]+)['"]\))`([\s\S]*?)`$/.exec(
        expr
      );
    if (mediaMatch) {
      const kind = mediaMatch[1] ?? "";
      const bp = mediaMatch[2] ?? "";
      const innerRaw = mediaMatch[3] ?? "";
      const innerResolved = resolveStaticInterpolations(
        innerRaw,
        knownStyled,
        fragmentMap,
        diagnostics,
        compName,
        source,
        exprOffset
      );
      if (kind === "motionAllowed") {
        baseCss += `@media (prefers-reduced-motion: no-preference) {\n${innerResolved}\n}`;
      } else if (kind === "reducedMotion") {
        baseCss += `@media (prefers-reduced-motion: reduce) {\n${innerResolved}\n}`;
      } else if (kind === "forcedColors") {
        baseCss += `@media (forced-colors: active) {\n${innerResolved}\n}`;
      } else if (kind === "light") {
        baseCss += `@media (prefers-color-scheme: light) {\n${innerResolved}\n}`;
      } else if (kind === "dark") {
        baseCss += `@media (prefers-color-scheme: dark) {\n${innerResolved}\n}`;
      } else if (bp && BREAKPOINT_MIN[bp]) {
        baseCss += `@media (min-width: ${BREAKPOINT_MIN[bp]}) {\n${innerResolved}\n}`;
      }
      continue;
    }

    const containerMatch =
      /^container\.up\(\s*['"]([^'"]+)['"](?:\s*,\s*['"]([^'"]+)['"])?\s*\)`([\s\S]*?)`$/.exec(
        expr
      );
    if (containerMatch) {
      const minW = containerMatch[1] ?? "320px";
      const cName = containerMatch[2] ? `${containerMatch[2]} ` : "";
      const innerResolved = resolveStaticInterpolations(
        containerMatch[3] ?? "",
        knownStyled,
        fragmentMap,
        diagnostics,
        compName,
        source,
        exprOffset
      );
      baseCss += `@container ${cName}(min-width: ${minW}) {\n${innerResolved}\n}`;
      continue;
    }

    // Reject value-position prop functions (e.g. `width: ${p => p.w};`) immediately
    const trimmedBase = baseCss.trimEnd();
    const lastColon = trimmedBase.lastIndexOf(":");
    const lastSemi = Math.max(
      trimmedBase.lastIndexOf(";"),
      trimmedBase.lastIndexOf("{"),
      trimmedBase.lastIndexOf("}")
    );
    const inDeclarationValue = lastColon > lastSemi;

    const arrow = !inDeclarationValue ? normalizeArrowExpr(expr) : null;
    if (arrow) {
      const { param, body } = arrow;

      // 1. Style map lookup: styleMap[p.variant]
      const mapLookup = new RegExp(
        `^([A-Za-z_$][A-Za-z0-9_$]*)\\[${param}\\.([A-Za-z0-9_]+)\\]$`
      ).exec(body);
      if (mapLookup) {
        const mapIdent = mapLookup[1] ?? "";
        const propName = mapLookup[2] ?? "";
        const mapObj = styleMaps.get(mapIdent);
        if (mapObj) {
          const keys = Object.keys(mapObj);
          if (!propMap.has(propName)) {
            propMap.set(propName, { name: propName, kind: "union", values: keys });
          }
          let valid = true;
          for (const k of keys) {
            if (!ensureDomainForCondition({ prop: propName, matchValue: k }, false, exprOffset)) {
              valid = false;
            }
          }
          if (valid) {
            for (const [k, entry] of Object.entries(mapObj)) {
              if (entry.fragmentClass) {
                propRules.push({
                  prop: propName,
                  matchValue: k,
                  cssBody: "",
                  fragmentClass: entry.fragmentClass
                });
              } else if (entry.importedIdent) {
                propRules.push({
                  prop: propName,
                  matchValue: k,
                  cssBody: "",
                  importedIdent: entry.importedIdent
                });
              } else if (entry.cssBody !== undefined) {
                propRules.push({
                  prop: propName,
                  matchValue: k,
                  cssBody: entry.cssBody
                });
              }
            }
          }
          continue;
        }
      }

      // 2. Ternary expression: cond ? trueBranch : falseBranch
      const qParts = splitTopLevelOperator(body, "?");
      if (qParts.length === 2) {
        const condParsed = parseSingleCondition(qParts[0]!, param);
        const colonParts = splitTopLevelOperator(qParts[1]!, ":");
        if (condParsed && colonParts.length === 2) {
          const trueTarget = resolveStyleTarget(
            colonParts[0]!,
            knownStyled,
            fragmentMap,
            importedValues,
            diagnostics,
            compName,
            source,
            exprOffset
          );
          const falseTarget = resolveStyleTarget(
            colonParts[1]!,
            knownStyled,
            fragmentMap,
            importedValues,
            diagnostics,
            compName,
            source,
            exprOffset
          );
          if (trueTarget && falseTarget) {
            if (ensureDomainForCondition(condParsed, true, exprOffset)) {
              pushRuleFromTarget(condParsed, trueTarget);
              if (typeof condParsed.matchValue === "boolean") {
                pushRuleFromTarget(
                  { prop: condParsed.prop, matchValue: !condParsed.matchValue },
                  falseTarget
                );
              } else if (falseTarget.kind !== "empty") {
                const domain = propMap.get(condParsed.prop);
                for (const altVal of domain?.values ?? []) {
                  if (altVal !== condParsed.matchValue) {
                    pushRuleFromTarget({ prop: condParsed.prop, matchValue: altVal }, falseTarget);
                  }
                }
              }
            }
            continue;
          }
        }
      }

      // 3. Conjunctions: cond1 && [cond2 && ...] target
      const andParts = splitTopLevelOperator(body, "&&");
      if (andParts.length >= 2) {
        const targetRaw = andParts[andParts.length - 1]!;
        const condRaws = andParts.slice(0, -1);
        const target = resolveStyleTarget(
          targetRaw,
          knownStyled,
          fragmentMap,
          importedValues,
          diagnostics,
          compName,
          source,
          exprOffset
        );
        const parsedConds = condRaws.map((c) => parseSingleCondition(c, param));
        if (target && parsedConds.every((c) => c !== null)) {
          const validConds = parsedConds as Array<{
            prop: string;
            matchValue: string | boolean;
          }>;
          const allowInfer = target.kind === "fragment" || target.kind === "imported";
          let ok = true;
          for (const c of validConds) {
            if (!ensureDomainForCondition(c, allowInfer, exprOffset)) {
              ok = false;
            }
          }
          if (ok) {
            if (validConds.length === 1) {
              pushRuleFromTarget(validConds[0]!, target);
            } else {
              compoundRules.push({
                conditions: validConds,
                cssBody: target.cssBody ?? "",
                fragmentClass: target.fragmentClass
              });
            }
          }
          continue;
        }
      }
    }

    diagnostics.push({
      code: "VUI001",
      line: lineAtOffset(source, exprOffset),
      message: `Unbounded dynamic interpolation '\${${expr}}' in ${compName} cannot be statically erased.`,
      fix: "Select precompiled fragments or finite literal variants using `({ prop }) => prop ? fragA : fragB` or `p => p.variant === 'primary' && css`...``."
    });
  }

  return {
    baseCss,
    baseFragmentClasses,
    propRules,
    compoundRules,
    inferredProps: Array.from(propMap.values())
  };
}

function resolveStaticInterpolations(
  raw: string,
  knownStyled: ReadonlySet<string>,
  fragmentMap?: ReadonlyMap<string, FragmentAst>,
  diagnostics?: Diagnostic[],
  ownerName?: string,
  fullSource?: string,
  baseOffset = 0
): string {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const start = raw.indexOf("${", i);
    if (start < 0) {
      out += raw.slice(i);
      break;
    }
    out += raw.slice(i, start);
    const end = findTemplateExprEnd(raw, start + 2);
    const expr = raw.slice(start + 2, end).trim();
    i = end + 1;
    if (TOKEN_EXPR_MAP[expr]) {
      out += TOKEN_EXPR_MAP[expr];
    } else if (knownStyled.has(expr)) {
      out += `.vui-${toKebab(expr)}`;
    } else if (fragmentMap?.has(expr)) {
      out += fragmentMap.get(expr)!.cssBody;
    } else if (expr.includes("=>") && diagnostics && fullSource) {
      diagnostics.push({
        code: "VUI001",
        line: lineAtOffset(fullSource, baseOffset + start),
        message: `Runtime function interpolation '\${${expr}}' is not permitted inside static css fragment '${ownerName ?? "fragment"}'.`,
        fix: "Move prop-dependent class selection to the styled component template."
      });
    } else {
      out += expr;
    }
  }
  return out;
}

function findTemplateExprEnd(src: string, startIdx: number): number {
  const end = findBalancedBrace(src, startIdx - 1);
  return end < 0 ? src.length - 1 : end;
}

function countPascalWords(name: string): number {
  const matches = name.match(/[A-Z][a-z0-9]*/g);
  return matches ? matches.length : 1;
}

function mintDefaultVariables(compName: string, baseCss: string): MintedVar[] {
  const minted: MintedVar[] = [];
  const words = countPascalWords(compName);
  if (words >= 3) {
    return minted;
  }
  const twoWordComp = words >= 2;

  const lines = baseCss.split("\n");
  let braceDepth = 0;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.includes("{")) braceDepth += (line.match(/\{/g) ?? []).length;
    if (line.includes("}")) braceDepth -= (line.match(/\}/g) ?? []).length;
    if (braceDepth !== 0) continue;

    const m = /^([a-z-]+)\s*:\s*([^;]+);$/.exec(line);
    if (!m) continue;
    const prop = m[1] ?? "";
    const val = (m[2] ?? "").trim();

    if (prop === "min-height") {
      minted.push({
        name: twoWordComp ? `${compName}Height` : `${compName}MinHeight`,
        defaultExpr: val,
        cssProp: "min-height"
      });
    } else if (prop === "border-radius") {
      minted.push({
        name: `${compName}Radius`,
        defaultExpr: val,
        cssProp: "border-radius"
      });
    } else if (prop === "gap") {
      minted.push({
        name: `${compName}Gap`,
        defaultExpr: val,
        cssProp: "gap"
      });
    } else if (prop === "padding" && !twoWordComp) {
      const parts = val.split(/\s+/);
      if (parts.length === 2) {
        minted.push({
          name: `${compName}PaddingY`,
          defaultExpr: parts[0] ?? val,
          cssProp: "padding-y"
        });
        minted.push({
          name: `${compName}PaddingX`,
          defaultExpr: parts[1] ?? val,
          cssProp: "padding-x"
        });
      }
    }
  }
  return minted;
}

function applyMintedVariables(
  compName: string,
  baseCss: string,
  minted: readonly MintedVar[]
): string {
  if (minted.length === 0) return baseCss;
  const kebabComp = toKebab(compName);
  const lines = baseCss.split("\n");
  let braceDepth = 0;
  const padY = minted.find((m) => m.cssProp === "padding-y");
  const padX = minted.find((m) => m.cssProp === "padding-x");

  return lines
    .map((rawLine) => {
      const trimmed = rawLine.trim();
      if (trimmed.includes("{")) braceDepth += (trimmed.match(/\{/g) ?? []).length;
      if (trimmed.includes("}")) braceDepth -= (trimmed.match(/\}/g) ?? []).length;
      if (braceDepth !== 0) return rawLine;

      for (const mv of minted) {
        if (
          (mv.cssProp === "min-height" ||
            mv.cssProp === "border-radius" ||
            mv.cssProp === "gap") &&
          new RegExp(`^\\s*${mv.cssProp}\\s*:`).test(rawLine)
        ) {
          return `  ${mv.cssProp}: var(--vui-${kebabComp}-${mv.cssProp}, #{$${mv.name}});`;
        }
      }
      if (padY && padX && /^\s*padding\s*:/.test(rawLine)) {
        return `  padding: var(--vui-${kebabComp}-padding-y, #{$${padY.name}}) var(--vui-${kebabComp}-padding-x, #{$${padX.name}});`;
      }
      return rawLine;
    })
    .join("\n");
}

function resolveRuleClassExpr(
  compKebab: string,
  propKebab: string,
  rule: PropRule
): { staticToken?: string; dynamicIdent?: string } {
  if (rule.importedIdent) {
    return { dynamicIdent: rule.importedIdent };
  }
  if (rule.fragmentClass) {
    return { staticToken: rule.fragmentClass };
  }
  if (rule.matchValue === true) {
    return { staticToken: `vui-${compKebab}--${propKebab}` };
  }
  if (rule.matchValue === false) {
    return { staticToken: `vui-${compKebab}--not-${propKebab}` };
  }
  return { staticToken: `vui-${compKebab}--${propKebab}-${rule.matchValue}` };
}

function generateComponentTs(
  comp: ComponentAst,
  allComponents: readonly ComponentAst[]
): string {
  const baseComp =
    comp.baseComponent && !comp.externalBase
      ? allComponents.find((c) => c.name === comp.baseComponent)
      : undefined;
  const mergedProps = baseComp
    ? mergePropDomains(baseComp.props, comp.props)
    : comp.props;
  const mergedAttrs = baseComp
    ? { ...baseComp.attrs, ...comp.attrs }
    : comp.attrs;

  const compKebab = toKebab(comp.name);
  const baseKebab = baseComp ? toKebab(baseComp.name) : undefined;

  const mapDecls: string[] = [];
  const paramEntries: string[] = [];
  const classExprs: string[] = [];

  const rootParts = [
    ...(baseKebab ? [`vui-${baseKebab}`] : []),
    `vui-${compKebab}`,
    ...(comp.baseFragmentClasses ?? [])
  ];
  const baseClass = rootParts.join(" ");

  const hasLoading = mergedProps.some((p) => p.name === "loading");
  const hasInvalid = mergedProps.some((p) => p.name === "invalid");
  const isButtonTag = !comp.externalBase && comp.tag === "button";

  for (const prop of mergedProps) {
    if (prop.name === "aria-label") continue;
    const propKebab = toKebab(prop.name);

    if (prop.kind === "boolean") {
      paramEntries.push(`${prop.name} = false`);
      const trueRule =
        comp.propRules.find((r) => r.prop === prop.name && r.matchValue === true) ??
        baseComp?.propRules.find((r) => r.prop === prop.name && r.matchValue === true);
      const falseRule =
        comp.propRules.find((r) => r.prop === prop.name && r.matchValue === false) ??
        baseComp?.propRules.find((r) => r.prop === prop.name && r.matchValue === false);
      const usedInCompound = Boolean(
        comp.compoundRules?.some((cr) =>
          cr.conditions.some((c) => c.prop === prop.name)
        )
      );

      if (trueRule || falseRule || usedInCompound) {
        const ownerKebab =
          comp.propRules.some((r) => r.prop === prop.name) || usedInCompound
            ? compKebab
            : baseKebab ?? compKebab;

        const trueBranch = trueRule
          ? resolveRuleClassExpr(ownerKebab, propKebab, trueRule)
          : usedInCompound
            ? { staticToken: `vui-${ownerKebab}--${propKebab}` }
            : undefined;
        const falseBranch = falseRule
          ? resolveRuleClassExpr(ownerKebab, propKebab, falseRule)
          : undefined;

        const fmtBranch = (
          b: { staticToken?: string; dynamicIdent?: string } | undefined
        ): string => {
          if (!b) return '""';
          if (b.dynamicIdent) return `(" " + ${b.dynamicIdent})`;
          return JSON.stringify(` ${b.staticToken}`);
        };

        classExprs.push(
          `(${prop.name} ? ${fmtBranch(trueBranch)} : ${fmtBranch(falseBranch)})`
        );
      }
    } else if (prop.kind === "union" && prop.values.length > 0) {
      const mapIdent = `_${comp.name}_${prop.name}`;
      const entries: string[] = [];
      let hasDynamicImport = false;

      for (const val of prop.values) {
        const ownRule = comp.propRules.find(
          (r) => r.prop === prop.name && r.matchValue === val
        );
        const baseRule = baseComp?.propRules.find(
          (r) => r.prop === prop.name && r.matchValue === val
        );
        const usedInCompound = Boolean(
          comp.compoundRules?.some((cr) =>
            cr.conditions.some((c) => c.prop === prop.name && c.matchValue === val)
          )
        );
        if (ownRule?.importedIdent) {
          hasDynamicImport = true;
          entries.push(`  ${JSON.stringify(val)}: " " + ${ownRule.importedIdent}`);
        } else if (ownRule) {
          const resolved = resolveRuleClassExpr(compKebab, propKebab, ownRule);
          entries.push(
            `  ${JSON.stringify(val)}: ${JSON.stringify(` ${resolved.staticToken}`)}`
          );
        } else if (usedInCompound) {
          entries.push(
            `  ${JSON.stringify(val)}: ${JSON.stringify(` vui-${compKebab}--${propKebab}-${val}`)}`
          );
        } else if (baseRule && baseKebab) {
          const resolved = resolveRuleClassExpr(baseKebab, propKebab, baseRule);
          entries.push(
            `  ${JSON.stringify(val)}: ${JSON.stringify(` ${resolved.staticToken}`)}`
          );
        } else {
          entries.push(`  ${JSON.stringify(val)}: ""`);
        }
      }
      void hasDynamicImport;
      mapDecls.push(
        `const ${mapIdent}: Readonly<Record<string, string>> = Object.freeze({\n  __proto__: null,\n${entries.join(",\n")}\n} as unknown as Record<string, string>);`
      );
      const defaultUnion =
        prop.name === "variant" && prop.values.includes("secondary")
          ? ` = "secondary"`
          : "";
      paramEntries.push(`${prop.name}${defaultUnion}`);
      classExprs.push(
        `(${prop.name} !== undefined && Object.hasOwn(${mapIdent}, String(${prop.name})) ? ${mapIdent}[String(${prop.name})] : "")`
      );
    }
  }

  for (const cr of comp.compoundRules ?? []) {
    if (cr.fragmentClass) {
      const condJs = cr.conditions
        .map((c) =>
          typeof c.matchValue === "boolean"
            ? c.matchValue
              ? `Boolean(${c.prop})`
              : `!${c.prop}`
            : `${c.prop} === ${JSON.stringify(c.matchValue)}`
        )
        .join(" && ");
      classExprs.push(`(${condJs} ? ${JSON.stringify(` ${cr.fragmentClass}`)} : "")`);
    }
  }

  for (const [attrKey, attrVal] of Object.entries(mergedAttrs)) {
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(attrKey)) {
      paramEntries.push(`${attrKey} = ${JSON.stringify(attrVal)}`);
    }
  }

  if (hasLoading && isButtonTag) {
    paramEntries.push("disabled");
  }
  paramEntries.push(
    "className",
    "style: _style",
    "dangerouslySetInnerHTML: _dangerouslySetInnerHTML",
    "...props"
  );

  const jsxProps: string[] = ["    ...props"];
  for (const [attrKey, attrVal] of Object.entries(mergedAttrs)) {
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(attrKey)) {
      jsxProps.push(`    ${attrKey}`);
    } else {
      jsxProps.push(`    ${JSON.stringify(attrKey)}: ${JSON.stringify(attrVal)}`);
    }
  }

  if (hasLoading) {
    if (isButtonTag) {
      jsxProps.push("    disabled: Boolean(disabled || loading)");
    }
    jsxProps.push('    "aria-busy": loading ? true : undefined');
    jsxProps.push('    "data-loading": loading ? "true" : undefined');
  }
  if (hasInvalid) {
    jsxProps.push('    "aria-invalid": invalid ? true : undefined');
  }

  const fullClassExpr = [
    JSON.stringify(baseClass),
    ...classExprs,
    '(className ? " " + className : "")'
  ].join(" + ");

  jsxProps.push(`    className: ${fullClassExpr}`);

  const jsxTarget =
    comp.externalBase && comp.baseComponent
      ? comp.baseComponent
      : JSON.stringify(comp.tag);

  const prefix = mapDecls.length > 0 ? mapDecls.join("\n") + "\n" : "";
  return `${prefix}export function ${comp.name}({ ${paramEntries.join(", ")} }: Omit<Record<string, any>, "style" | "dangerouslySetInnerHTML">) {\n  return _jsx(${jsxTarget}, {\n${jsxProps.join(",\n")}\n  });\n}\n`;
}

function mergePropDomains(
  baseProps: readonly PropDomain[],
  ownProps: readonly PropDomain[]
): PropDomain[] {
  const map = new Map<string, PropDomain>();
  for (const p of baseProps) map.set(p.name, p);
  for (const p of ownProps) map.set(p.name, p);
  return Array.from(map.values());
}

export function toKebab(input: string): string {
  return input
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/_/g, "-")
    .toLowerCase();
}

export interface LocalTag {
  readonly tag: string;
  readonly className: string;
  readonly attrs?: Readonly<Record<string, string | boolean | number>>;
}

export function transformJsxToRuntimeCalls(
  code: string,
  localTags: ReadonlyMap<string, LocalTag>
): string {
  let out = "";
  let i = 0;

  while (i < code.length) {
    const ch = code[i] ?? "";
    if (ch === '"' || ch === "'" || ch === "`") {
      const endStr = skipStringLiteral(code, i);
      out += code.slice(i, endStr);
      i = endStr;
      continue;
    }
    if (ch === "/" && code[i + 1] === "/") {
      const nl = code.indexOf("\n", i);
      const end = nl < 0 ? code.length : nl;
      out += code.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const close = code.indexOf("*/", i + 2);
      const end = close < 0 ? code.length : close + 2;
      out += code.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "<" && isJsxStart(code, i, out)) {
      const parsed = parseJsxElement(code, i, localTags);
      if (parsed) {
        out += parsed.expr;
        i = parsed.nextIndex;
        continue;
      }
    }
    out += ch;
    i += 1;
  }

  return out;
}

function isJsxStart(code: string, idx: number, precedingOut: string): boolean {
  const next = code[idx + 1] ?? "";
  if (!/[A-Za-z>]/.test(next)) return false;

  const trimmedBefore = precedingOut.trimEnd();
  if (trimmedBefore.length === 0) return true;
  const lastChar = trimmedBefore[trimmedBefore.length - 1] ?? "";
  if (/[=(\[{,:?&|!;]/.test(lastChar) || trimmedBefore.endsWith("=>")) {
    return true;
  }
  if (/\b(?:return|case)\s*$/.test(trimmedBefore)) {
    return true;
  }
  return false;
}

function parseJsxElement(
  code: string,
  startIdx: number,
  localTags: ReadonlyMap<string, LocalTag>
): { expr: string; nextIndex: number } | null {
  let i = startIdx + 1;
  if (code[i] === ">") {
    i += 1;
    const children = parseJsxChildren(code, i, "", localTags);
    if (!children) return null;
    return {
      expr: formatJsxCall("_Fragment", [], children.items),
      nextIndex: children.nextIndex
    };
  }

  const nameMatch = /^[A-Za-z_$][A-Za-z0-9_$.-]*/.exec(code.slice(i));
  if (!nameMatch) return null;
  const rawTagName = nameMatch[0];
  i += rawTagName.length;

  const attrsResult = parseJsxAttributes(code, i, localTags);
  if (!attrsResult) return null;
  i = attrsResult.nextIndex;

  const localInfo = localTags.get(rawTagName);
  const targetExpr = localInfo
    ? JSON.stringify(localInfo.tag)
    : /^[a-z]/.test(rawTagName)
      ? JSON.stringify(rawTagName)
      : rawTagName;

  const propEntries = localInfo
    ? injectLocalClass(attrsResult.entries, localInfo.className, localInfo.attrs)
    : attrsResult.entries;

  if (attrsResult.selfClosing) {
    return {
      expr: formatJsxCall(targetExpr, propEntries, []),
      nextIndex: i
    };
  }

  const children = parseJsxChildren(code, i, rawTagName, localTags);
  if (!children) return null;
  return {
    expr: formatJsxCall(targetExpr, propEntries, children.items),
    nextIndex: children.nextIndex
  };
}

type JsxAttrEntry =
  | { kind: "prop"; key: string; valExpr: string }
  | { kind: "spread"; expr: string };

function injectLocalClass(
  entries: readonly JsxAttrEntry[],
  baseClass: string,
  defaultAttrs?: Readonly<Record<string, string | boolean | number>>
): JsxAttrEntry[] {
  const defaultEntries: JsxAttrEntry[] = [];
  if (defaultAttrs) {
    for (const [k, v] of Object.entries(defaultAttrs)) {
      defaultEntries.push({
        kind: "prop",
        key: k,
        valExpr: JSON.stringify(v)
      });
    }
  }
  const existingIdx = entries.findIndex(
    (e) => e.kind === "prop" && e.key === "className"
  );
  if (existingIdx < 0) {
    return [
      ...defaultEntries,
      { kind: "prop", key: "className", valExpr: JSON.stringify(baseClass) },
      ...entries
    ];
  }
  return [
    ...defaultEntries,
    ...entries.map((entry, idx) => {
      if (idx !== existingIdx || entry.kind !== "prop") return entry;
      return {
        kind: "prop",
        key: "className",
        valExpr: `${JSON.stringify(baseClass)} + (${entry.valExpr} ? " " + (${entry.valExpr}) : "")`
      };
    })
  ];
}

function parseJsxAttributes(
  code: string,
  startIdx: number,
  localTags: ReadonlyMap<string, LocalTag>
): { entries: JsxAttrEntry[]; selfClosing: boolean; nextIndex: number } | null {
  const entries: JsxAttrEntry[] = [];
  let i = startIdx;

  while (i < code.length) {
    while (i < code.length && /\s/.test(code[i] ?? "")) i += 1;
    if (code[i] === "/" && code[i + 1] === ">") {
      return { entries, selfClosing: true, nextIndex: i + 2 };
    }
    if (code[i] === ">") {
      return { entries, selfClosing: false, nextIndex: i + 1 };
    }
    if (code[i] === "{") {
      const braceEnd = findBalancedBrace(code, i);
      if (braceEnd < 0) return null;
      const inner = code.slice(i + 1, braceEnd).trim();
      if (inner.startsWith("...")) {
        entries.push({
          kind: "spread",
          expr: transformJsxToRuntimeCalls(inner.slice(3).trim(), localTags)
        });
      }
      i = braceEnd + 1;
      continue;
    }

    const attrMatch = /^[A-Za-z_:][A-Za-z0-9_.:-]*/.exec(code.slice(i));
    if (!attrMatch) return null;
    const attrName = attrMatch[0];
    i += attrName.length;
    while (i < code.length && /\s/.test(code[i] ?? "")) i += 1;

    if (code[i] !== "=") {
      entries.push({ kind: "prop", key: attrName, valExpr: "true" });
      continue;
    }
    i += 1;
    while (i < code.length && /\s/.test(code[i] ?? "")) i += 1;

    const valChar = code[i] ?? "";
    if (valChar === '"' || valChar === "'") {
      const strEnd = skipStringLiteral(code, i);
      entries.push({
        kind: "prop",
        key: attrName,
        valExpr: code.slice(i, strEnd)
      });
      i = strEnd;
    } else if (valChar === "{") {
      const braceEnd = findBalancedBrace(code, i);
      if (braceEnd < 0) return null;
      const rawExpr = code.slice(i + 1, braceEnd).trim();
      entries.push({
        kind: "prop",
        key: attrName,
        valExpr: transformJsxToRuntimeCalls(rawExpr, localTags)
      });
      i = braceEnd + 1;
    } else {
      return null;
    }
  }
  return null;
}

function parseJsxChildren(
  code: string,
  startIdx: number,
  tagName: string,
  localTags: ReadonlyMap<string, LocalTag>
): { items: string[]; nextIndex: number } | null {
  const items: string[] = [];
  let i = startIdx;
  let textStart = i;

  const flushText = (endIdx: number) => {
    const raw = code.slice(textStart, endIdx);
    const normalized = normalizeJsxText(raw);
    if (normalized.length > 0) {
      items.push(JSON.stringify(normalized));
    }
  };

  while (i < code.length) {
    if (code[i] === "<" && code[i + 1] === "/") {
      flushText(i);
      const closeEnd = code.indexOf(">", i + 2);
      if (closeEnd < 0) return null;
      const closedName = code.slice(i + 2, closeEnd).trim();
      if (closedName !== tagName) return null;
      return { items, nextIndex: closeEnd + 1 };
    }
    if (code[i] === "<") {
      flushText(i);
      const child = parseJsxElement(code, i, localTags);
      if (!child) return null;
      items.push(child.expr);
      i = child.nextIndex;
      textStart = i;
      continue;
    }
    if (code[i] === "{") {
      flushText(i);
      const braceEnd = findBalancedBrace(code, i);
      if (braceEnd < 0) return null;
      const expr = code.slice(i + 1, braceEnd).trim();
      if (expr.length > 0 && !/^\/\*[\s\S]*\*\/$/.test(expr)) {
        items.push(transformJsxToRuntimeCalls(expr, localTags));
      }
      i = braceEnd + 1;
      textStart = i;
      continue;
    }
    i += 1;
  }
  return null;
}

function normalizeJsxText(raw: string): string {
  if (!raw.includes("\n")) return raw;
  const lines = raw.split("\n").map((line, idx, arr) => {
    let s = line;
    if (idx > 0) s = s.trimStart();
    if (idx < arr.length - 1) s = s.trimEnd();
    return s;
  });
  return lines.filter((l) => l.length > 0).join(" ");
}

function formatJsxCall(
  targetExpr: string,
  entries: readonly JsxAttrEntry[],
  children: readonly string[]
): string {
  let keyExpr: string | undefined;
  const propParts: string[] = [];

  for (const entry of entries) {
    if (entry.kind === "spread") {
      propParts.push(`...${entry.expr}`);
    } else if (entry.key === "key") {
      keyExpr = entry.valExpr;
    } else {
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(entry.key)
        ? entry.key
        : JSON.stringify(entry.key);
      propParts.push(`${safeKey}: ${entry.valExpr}`);
    }
  }

  let fnName = "_jsx";
  if (children.length === 1) {
    propParts.push(`children: ${children[0]}`);
  } else if (children.length > 1) {
    fnName = "_jsxs";
    propParts.push(`children: [${children.join(", ")}]`);
  }

  const propsObj = propParts.length > 0 ? `{ ${propParts.join(", ")} }` : "{}";
  if (keyExpr !== undefined) {
    return `${fnName}(${targetExpr}, ${propsObj}, ${keyExpr})`;
  }
  return `${fnName}(${targetExpr}, ${propsObj})`;
}

function isUnescapedAt(code: string, idx: number): boolean {
  let bs = 0;
  let k = idx;
  while (k > 0 && code[k - 1] === "\\") {
    bs += 1;
    k -= 1;
  }
  return (bs & 1) === 0;
}

function skipStringLiteral(code: string, startIdx: number): number {
  const quote = code[startIdx] ?? '"';
  let i = startIdx + 1;
  while (i < code.length) {
    const ch = code[i] ?? "";
    if (
      quote === "`" &&
      ch === "$" &&
      code[i + 1] === "{" &&
      isUnescapedAt(code, i)
    ) {
      const end = findBalancedBrace(code, i + 1);
      i = end < 0 ? code.length : end + 1;
      continue;
    }
    if (ch === quote && isUnescapedAt(code, i)) {
      return i + 1;
    }
    i += 1;
  }
  return code.length;
}

function findBalancedBrace(code: string, openBraceIdx: number): number {
  let depth = 0;
  let i = openBraceIdx;
  while (i < code.length) {
    const ch = code[i] ?? "";
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skipStringLiteral(code, i);
      continue;
    }
    if (ch === "/" && code[i + 1] === "/") {
      const nl = code.indexOf("\n", i);
      i = nl < 0 ? code.length : nl + 1;
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const close = code.indexOf("*/", i + 2);
      i = close < 0 ? code.length : close + 2;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function readDirectiveEnd(code: string): number {
  const sourceFile = ts.createSourceFile("module.tsx", code, ts.ScriptTarget.Latest);
  let end = 0;
  for (const statement of sourceFile.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    end = statement.end;
  }
  return end;
}

export function insertStyleImports(code: string, imports: readonly string[]): string {
  if (imports.length === 0) return code;
  const end = readDirectiveEnd(code);
  const prologue = end ? code.slice(0, end) + "\n" : "";
  return prologue + imports.join("\n") + "\n" + code.slice(end);
}

function finalizeEsmImports(jsCode: string, prologue: string): string {
  const usesJsx = /\b_jsx\s*\(/.test(jsCode);
  const usesJsxs = /\b_jsxs\s*\(/.test(jsCode);
  const usesFragment = /\b_Fragment\b/.test(jsCode);

  const runtimeSpecs: string[] = [];
  if (usesJsx) runtimeSpecs.push("jsx as _jsx");
  if (usesJsxs) runtimeSpecs.push("jsxs as _jsxs");
  if (usesFragment) runtimeSpecs.push("Fragment as _Fragment");

  const rewrittenImports = jsCode
    .replace(/(from\s+["']\.[^"']*?)\.(?:tsx|ts)(["'])/g, "$1.js$2")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line, idx, arr) => !(line === "" && (arr[idx - 1] ?? "") === ""))
    .join("\n")
    .trim();

  const header =
    runtimeSpecs.length > 0
      ? `import { ${runtimeSpecs.join(", ")} } from "react/jsx-runtime";\n`
      : "";

  // The same client boundary must apply to both the module and isolated exports.
  return (prologue + header + rewrittenImports).trim() + "\n";
}
