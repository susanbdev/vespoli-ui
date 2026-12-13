export interface PropRecord {
  readonly name: string;
  readonly type: string;
  readonly required: boolean;
  readonly defaultValue?: string | boolean | number;
  readonly description?: string;
}

export interface VariantRecord {
  readonly name: string;
  readonly kind: "boolean" | "enum";
  readonly values: readonly string[];
  readonly defaultValue?: string | boolean;
  readonly modifierClasses: readonly string[];
}

export interface AccessibilityRecord {
  readonly role?: string;
  readonly nativeSemantics: string;
  readonly requiredAttributes?: readonly string[];
  readonly keyboardInteractions?: readonly string[];
  readonly relationships?: readonly string[];
}

export interface ComponentStyleRecord {
  readonly scope: "module";
  readonly runtimeGeneration: false;
  readonly rootClass: string;
  readonly modifiers: readonly string[];
  readonly fragments: readonly string[];
  readonly tokens: readonly string[];
  readonly globalTokens: readonly string[];
  readonly scssVars: readonly string[];
  readonly cssAsset: string;
  readonly cssDependencies: readonly string[];
  readonly scssPartial: string;
}

export interface AgentComponentRecord {
  readonly schemaVersion: 1;
  readonly component: string;
  readonly category:
    | "layout"
    | "typography"
    | "actions"
    | "forms"
    | "selection"
    | "overlays"
    | "data"
    | "feedback"
    | "canvas";
  readonly element: string;
  readonly namespace: string;
  readonly import: string;
  readonly namedImport: string;
  readonly sourceModule: string;
  readonly composition: "children" | "void" | "canvas";
  readonly stateOwnership: "external" | "browser-native";
  readonly networkAccess: false;
  readonly ssrCompatible: boolean;
  readonly browserOnly: boolean;
  readonly inheritedAttributes: string;
  readonly refType: string;
  readonly events: readonly string[];
  readonly props: readonly PropRecord[];
  readonly variants: readonly VariantRecord[];
  readonly accessibility: AccessibilityRecord;
  readonly styles: ComponentStyleRecord;
  readonly dependencies: readonly string[];
  readonly deprecated?: string;
}

export interface ComponentManifestEntry {
  readonly name: string;
  readonly tag: string;
  readonly namespace: string;
  readonly module: string;
  readonly importPath: string;
  readonly cssAsset: string;
  readonly cssDependencies: readonly string[];
  readonly styleProps: ReadonlyArray<{
    readonly name: string;
    readonly values: readonly string[];
  }>;
  readonly fragments: readonly string[];
  readonly componentTokens: readonly string[];
  readonly globalTokens: readonly string[];
  readonly scssVars: readonly string[];
}

export interface ManifestDoc {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly runtimeStyleBytes: 0;
  readonly tokenCount: number;
  readonly componentCount: number;
  readonly foundations: ReadonlyArray<{
    readonly id: string;
    readonly cssAsset: string;
    readonly scssPartial: string;
  }>;
  readonly components: readonly ComponentManifestEntry[];
}

export interface TokenManifestDoc {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly tokenCount: number;
  readonly domains: readonly string[];
  readonly tokens: ReadonlyArray<{
    readonly path: string;
    readonly domain: string;
    readonly scssVar: string;
    readonly cssVar: string;
    readonly lightValue: string;
    readonly darkValue: string;
    readonly description: string;
  }>;
  readonly themes: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly colorScheme: "light" | "dark";
    readonly overrideCount: number;
  }>;
}

export interface AssetEntry {
  readonly path: string;
  readonly kind: "esm" | "declaration" | "subpath" | "css" | "scss" | "font" | "manifest" | "sourcemap";
  readonly bytes: number;
  readonly gzipBytes: number;
  readonly sha256: string;
}

export interface AssetManifestDoc {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly totalAssets: number;
  readonly aggregateCssBytes: number;
  readonly aggregateCssGzipBytes: number;
  readonly assets: readonly AssetEntry[];
}

export interface FontAssetRecord {
  readonly id: string;
  readonly family: string;
  readonly fileName: string;
  readonly format: "woff2";
  readonly weight: string;
  readonly style: "normal" | "italic";
  readonly subset: string;
  readonly unicodeRange: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly license: string;
  readonly licenseNoticeFile: string;
  readonly optional: boolean;
  readonly preloadRecommended: boolean;
  readonly fallbackMetrics?: {
    readonly fallbackFamily: string;
    readonly sizeAdjust: string;
    readonly ascentOverride: string;
    readonly descentOverride: string;
    readonly lineGapOverride: string;
  };
}

export interface FontManifestDoc {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly fonts: readonly FontAssetRecord[];
}
