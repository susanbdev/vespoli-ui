// Zero-runtime, strict-CSP strictly linear O(n) syntax tokenizer (TSX/TS/JS, SCSS/CSS, JSON).
// Zero external dependencies, zero recursion, zero backtracking regexes, zero HTML string assembly.

const TS_KEYWORDS = new Set([
  "import", "from", "export", "default", "const", "let", "var", "function", "return",
  "async", "await", "if", "else", "for", "of", "in", "while", "do", "switch", "case",
  "break", "continue", "try", "catch", "finally", "throw", "new", "delete", "typeof",
  "instanceof", "void", "this", "class", "extends", "implements", "type", "interface",
  "readonly", "as", "satisfies", "keyof", "infer", "enum", "yield"
]);

const TS_LITERALS = new Set(["true", "false", "null", "undefined", "NaN", "Infinity"]);

const TS_BUILTIN_TYPES = new Set([
  "string", "number", "boolean", "unknown", "never", "object", "symbol", "bigint",
  "Partial", "Readonly", "Record", "Promise", "Array", "Map", "Set", "Date",
  "Uint8Array", "Float32Array", "Request", "Response"
]);

function isIdentStart(ch) {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36;
}

function isIdentPart(ch) {
  const code = ch.charCodeAt(0);
  return isIdentStart(ch) || (code >= 48 && code <= 57);
}

function isDigit(ch) {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function pushToken(out, cls, text) {
  if (!text) return;
  out.push([cls, text]);
}

function readQuoted(src, start, quote) {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (ch === "\n") return i;
    i += 1;
  }
  return src.length;
}

function skipSpaces(src, idx) {
  let i = idx;
  while (i < src.length && (src[i] === " " || src[i] === "\t")) i += 1;
  return i;
}

function readWord(src, start) {
  let j = start;
  while (j < src.length && isIdentPart(src[j])) j += 1;
  return src.slice(start, j);
}

function scanTemplateSegment(src, start, out, templateStack) {
  let segStart = start;
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      i = Math.min(src.length, i + 2);
      continue;
    }
    if (ch === "`") {
      i += 1;
      pushToken(out, "tok-str", src.slice(segStart, i));
      return i;
    }
    if (ch === "$" && src[i + 1] === "{") {
      if (i > segStart) pushToken(out, "tok-str", src.slice(segStart, i));
      pushToken(out, "tok-punc", "${");
      templateStack.push(0);
      return i + 2;
    }
    i += 1;
  }
  if (segStart < src.length) {
    pushToken(out, "tok-str", src.slice(segStart));
  }
  return src.length;
}

function scanTsx(src, out) {
  let i = 0;
  let prevMeaningful = "";
  let prevPunc = "";
  let inJsxOpenTag = false;
  let jsxExprDepth = 0;
  const templateStack = [];

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1] || "";

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\n") {
      let j = i + 1;
      while (j < src.length && (src[j] === " " || src[j] === "\t" || src[j] === "\n")) j += 1;
      pushToken(out, null, src.slice(i, j));
      i = j;
      continue;
    }

    // Line comment
    if (ch === "/" && next === "/") {
      const nl = src.indexOf("\n", i + 2);
      const end = nl === -1 ? src.length : nl;
      pushToken(out, "tok-cmt", src.slice(i, end));
      i = end;
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      const close = src.indexOf("*/", i + 2);
      const end = close === -1 ? src.length : close + 2;
      pushToken(out, "tok-cmt", src.slice(i, end));
      i = end;
      continue;
    }

    // Single or double quoted string
    if (ch === '"' || ch === "'") {
      const end = readQuoted(src, i, ch);
      pushToken(out, "tok-str", src.slice(i, end));
      prevMeaningful = "str";
      i = end;
      continue;
    }

    // Template literal opening (iterative O(n) stack; supports nested templates & comments in ${...})
    if (ch === "`") {
      pushToken(out, "tok-str", "`");
      i = scanTemplateSegment(src, i + 1, out, templateStack);
      prevMeaningful = templateStack.length > 0 ? "punc" : "str";
      prevPunc = templateStack.length > 0 ? "{" : "";
      continue;
    }

    // Closing brace of active template ${...} expression resumes the outer template segment
    if (ch === "}" && templateStack.length > 0) {
      const top = templateStack[templateStack.length - 1];
      if (top === 0) {
        templateStack.pop();
        pushToken(out, "tok-punc", "}");
        i = scanTemplateSegment(src, i + 1, out, templateStack);
        prevMeaningful = templateStack.length > 0 ? "punc" : "str";
        prevPunc = templateStack.length > 0 ? "{" : "";
        continue;
      }
      templateStack[templateStack.length - 1] = top - 1;
      if (inJsxOpenTag && jsxExprDepth > 0) jsxExprDepth -= 1;
      pushToken(out, "tok-punc", "}");
      prevMeaningful = "punc";
      prevPunc = "}";
      i += 1;
      continue;
    }

    // JSX closing or opening tag (<Button, </Toolbar>, <ul>, <li>)
    if (ch === "<") {
      const isClose = next === "/";
      const nameStart = isClose ? i + 2 : i + 1;
      if (nameStart < src.length && isIdentStart(src[nameStart])) {
        const allowAfterPunc = prevMeaningful === "punc" && prevPunc !== ")" && prevPunc !== "]";
        const allowTag = isClose || prevMeaningful === "" || allowAfterPunc
          || prevMeaningful === "op" || prevMeaningful === "kw" || prevMeaningful === "tagClose";
        if (allowTag) {
          let nameEnd = nameStart + 1;
          while (nameEnd < src.length && (isIdentPart(src[nameEnd]) || src[nameEnd] === "-")) nameEnd += 1;
          const tagName = src.slice(nameStart, nameEnd);
          const afterName = src[nameEnd] || "";
          const nextWordIdx = skipSpaces(src, nameEnd);
          const nextWord = nextWordIdx < src.length && isIdentStart(src[nextWordIdx])
            ? readWord(src, nextWordIdx)
            : "";
          const isGenericClause = !isClose && nextWord === "extends";
          if (!isGenericClause && (afterName === ">" || afterName === "/" || afterName === " " || afterName === "\n" || afterName === "\t")) {
            pushToken(out, "tok-punc", isClose ? "</" : "<");
            const isComponent = tagName.charCodeAt(0) >= 65 && tagName.charCodeAt(0) <= 90;
            pushToken(out, isComponent ? "tok-type" : "tok-tag", tagName);
            if (isClose && afterName === ">") {
              pushToken(out, "tok-punc", ">");
              inJsxOpenTag = false;
              jsxExprDepth = 0;
              prevMeaningful = "tagClose";
              i = nameEnd + 1;
            } else {
              inJsxOpenTag = !isClose;
              jsxExprDepth = 0;
              prevMeaningful = "tag";
              i = nameEnd;
            }
            continue;
          }
        }
      }
    }

    // Track braces for both active template ${...} expressions and JSX tag expressions
    if (ch === "{") {
      if (templateStack.length > 0) templateStack[templateStack.length - 1] += 1;
      if (inJsxOpenTag) jsxExprDepth += 1;
      pushToken(out, "tok-punc", "{");
      prevMeaningful = "punc";
      prevPunc = "{";
      i += 1;
      continue;
    }
    if (inJsxOpenTag && jsxExprDepth > 0 && ch === "}") {
      jsxExprDepth -= 1;
      pushToken(out, "tok-punc", "}");
      prevMeaningful = "punc";
      prevPunc = "}";
      i += 1;
      continue;
    }

    // Closing of JSX open tag (/> or >)
    if (inJsxOpenTag && jsxExprDepth === 0 && ch === "/" && next === ">") {
      pushToken(out, "tok-punc", "/>");
      inJsxOpenTag = false;
      prevMeaningful = "tagClose";
      i += 2;
      continue;
    }
    if (inJsxOpenTag && jsxExprDepth === 0 && ch === ">") {
      pushToken(out, "tok-punc", ">");
      inJsxOpenTag = false;
      prevMeaningful = "tagClose";
      i += 1;
      continue;
    }

    // Numeric literal
    if (isDigit(ch)) {
      let j = i + 1;
      while (j < src.length && (isIdentPart(src[j]) || src[j] === ".")) j += 1;
      pushToken(out, "tok-num", src.slice(i, j));
      prevMeaningful = "num";
      i = j;
      continue;
    }

    // Identifiers, keywords, types, functions, JSX attributes, properties
    if (isIdentStart(ch)) {
      let j = i + 1;
      const allowHyphen = inJsxOpenTag && jsxExprDepth === 0;
      while (j < src.length && (isIdentPart(src[j]) || (allowHyphen && src[j] === "-"))) j += 1;
      const word = src.slice(i, j);
      const afterIdx = skipSpaces(src, j);
      const afterCh = src[afterIdx] || "";
      const hasRawSpace = j < src.length && (src[j] === " " || src[j] === "\t" || src[j] === "\n");

      if (allowHyphen && (afterCh === "=" || afterCh === ">" || afterCh === "/" || hasRawSpace)) {
        pushToken(out, "tok-attr", word);
        prevMeaningful = "attr";
      } else if (TS_KEYWORDS.has(word)) {
        pushToken(out, "tok-kw", word);
        prevMeaningful = "kw";
      } else if (TS_LITERALS.has(word)) {
        pushToken(out, "tok-num", word);
        prevMeaningful = "num";
      } else if (afterCh === "(") {
        pushToken(out, "tok-fn", word);
        prevMeaningful = "id";
      } else if (prevMeaningful === "dot") {
        pushToken(out, "tok-prop", word);
        prevMeaningful = "id";
      } else if (TS_BUILTIN_TYPES.has(word) || (word.charCodeAt(0) >= 65 && word.charCodeAt(0) <= 90 && /[a-z]/.test(word))) {
        pushToken(out, "tok-type", word);
        prevMeaningful = "id";
      } else if (afterCh === ":" && prevMeaningful !== "op") {
        pushToken(out, "tok-prop", word);
        prevMeaningful = "id";
      } else {
        pushToken(out, "tok-id", word);
        prevMeaningful = "id";
      }
      i = j;
      continue;
    }

    // Multi-char operators
    const two = src.slice(i, i + 2);
    const three = src.slice(i, i + 3);
    if (three === "===" || three === "!==" || three === "...") {
      pushToken(out, "tok-op", three);
      prevMeaningful = "op";
      i += 3;
      continue;
    }
    if (two === "=>" || two === "==" || two === "!=" || two === "<=" || two === ">="
      || two === "&&" || two === "||" || two === "??" || two === "+=" || two === "-="
      || two === "++" || two === "--" || two === "?.") {
      pushToken(out, "tok-op", two);
      prevMeaningful = two === "?." ? "dot" : "op";
      i += 2;
      continue;
    }

    // Punctuation vs single-char operator
    if (ch === ".") {
      pushToken(out, "tok-punc", ".");
      prevMeaningful = "dot";
      prevPunc = ".";
      i += 1;
      continue;
    }
    if ("{}()[];,".includes(ch)) {
      pushToken(out, "tok-punc", ch);
      prevMeaningful = "punc";
      prevPunc = ch;
      i += 1;
      continue;
    }
    if ("=+-*/<>!?:|&~%^".includes(ch)) {
      pushToken(out, "tok-op", ch);
      prevMeaningful = "op";
      i += 1;
      continue;
    }

    pushToken(out, null, ch);
    i += 1;
  }
}

function scanScss(src, out) {
  let i = 0;
  let braceDepth = 0;

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1] || "";

    if (ch === " " || ch === "\t" || ch === "\n") {
      let j = i + 1;
      while (j < src.length && (src[j] === " " || src[j] === "\t" || src[j] === "\n")) j += 1;
      pushToken(out, null, src.slice(i, j));
      i = j;
      continue;
    }

    if (ch === "/" && next === "/") {
      const nl = src.indexOf("\n", i + 2);
      const end = nl === -1 ? src.length : nl;
      pushToken(out, "tok-cmt", src.slice(i, end));
      i = end;
      continue;
    }
    if (ch === "/" && next === "*") {
      const close = src.indexOf("*/", i + 2);
      const end = close === -1 ? src.length : close + 2;
      pushToken(out, "tok-cmt", src.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const end = readQuoted(src, i, ch);
      pushToken(out, "tok-str", src.slice(i, end));
      i = end;
      continue;
    }

    if (ch === "@" || ch === "!") {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_-]/.test(src[j])) j += 1;
      pushToken(out, "tok-kw", src.slice(i, j));
      i = j;
      continue;
    }

    if (ch === "$" || (ch === "-" && next === "-")) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_-]/.test(src[j])) j += 1;
      pushToken(out, "tok-attr", src.slice(i, j));
      i = j;
      continue;
    }

    if (ch === "#" && /[0-9A-Fa-f]/.test(next)) {
      let j = i + 1;
      while (j < src.length && /[0-9A-Fa-f]/.test(src[j])) j += 1;
      pushToken(out, "tok-num", src.slice(i, j));
      i = j;
      continue;
    }

    if ((ch === "." || ch === "#") && /[A-Za-z_-]/.test(next)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_-]/.test(src[j])) j += 1;
      pushToken(out, "tok-type", src.slice(i, j));
      i = j;
      continue;
    }

    if (isDigit(ch)) {
      let j = i + 1;
      while (j < src.length && /[0-9.a-zA-Z%]/.test(src[j])) j += 1;
      pushToken(out, "tok-num", src.slice(i, j));
      i = j;
      continue;
    }

    if (/[A-Za-z_-]/.test(ch)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_-]/.test(src[j])) j += 1;
      const word = src.slice(i, j);
      const afterCh = src[skipSpaces(src, j)] || "";
      if (afterCh === "(") pushToken(out, "tok-fn", word);
      else if (afterCh === ":" && braceDepth > 0) pushToken(out, "tok-prop", word);
      else pushToken(out, "tok-id", word);
      i = j;
      continue;
    }

    if (ch === "{") braceDepth += 1;
    else if (ch === "}" && braceDepth > 0) braceDepth -= 1;

    if ("{}()[];,:>".includes(ch)) {
      pushToken(out, "tok-punc", ch);
    } else {
      pushToken(out, null, ch);
    }
    i += 1;
  }
}

function scanJson(src, out) {
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\t" || ch === "\n") {
      let j = i + 1;
      while (j < src.length && (src[j] === " " || src[j] === "\t" || src[j] === "\n")) j += 1;
      pushToken(out, null, src.slice(i, j));
      i = j;
      continue;
    }
    if (ch === '"') {
      const end = readQuoted(src, i, '"');
      const afterCh = src[skipSpaces(src, end)] || "";
      pushToken(out, afterCh === ":" ? "tok-attr" : "tok-str", src.slice(i, end));
      i = end;
      continue;
    }
    if (isDigit(ch) || (ch === "-" && isDigit(src[i + 1] || ""))) {
      let j = i + 1;
      while (j < src.length && /[0-9.eE+-]/.test(src[j])) j += 1;
      pushToken(out, "tok-num", src.slice(i, j));
      i = j;
      continue;
    }
    if (/[a-z]/.test(ch)) {
      let j = i + 1;
      while (j < src.length && /[a-z]/.test(src[j])) j += 1;
      const word = src.slice(i, j);
      pushToken(out, word === "true" || word === "false" || word === "null" ? "tok-num" : "tok-id", word);
      i = j;
      continue;
    }
    pushToken(out, "{}[]:,".includes(ch) ? "tok-punc" : null, ch);
    i += 1;
  }
}

function detectLanguage(source, explicit) {
  if (explicit) return explicit;
  const trimmed = source.trimStart();
  if (trimmed.startsWith("@layer") || trimmed.startsWith("$vui-") || trimmed.startsWith(":root")) {
    return "scss";
  }
  if ((trimmed.startsWith("{") || trimmed.startsWith("[")) && /"\s*:/.test(trimmed) && !/\b(?:import|const|export|function)\b/.test(trimmed)) {
    return "json";
  }
  return "tsx";
}

export function tokenizeCode(source, lang) {
  const text = String(source ?? "");
  const resolved = detectLanguage(text, lang);
  const tokens = [];
  if (resolved === "scss" || resolved === "css") {
    scanScss(text, tokens);
  } else if (resolved === "json") {
    scanJson(text, tokens);
  } else {
    scanTsx(text, tokens);
  }
  return tokens;
}
