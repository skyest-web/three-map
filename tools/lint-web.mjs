#!/usr/bin/env node
/**
 * lint-web.mjs —— 本工程的零依赖静态检查（ESLint 的降级替代）
 *
 * 沿用原仓库 tools/lint-web.mjs 的实现（只改了扫描根目录），检查范围不变：
 * 网络恢复后可以 `npm i -D eslint globals` 再把 scripts.lint 切成真 ESLint。
 *
 * 本脚本检查两类问题（都不依赖任何第三方包）：
 *   1. ESM 语法错误 —— 直接 spawn `node --check`
 *   2. 对象字面量重复键（no-dupe-keys）—— 自己写词法扫描
 *      这是踩过的坑：对象里写两遍同名方法在 JS 里合法（后者静默覆盖前者），
 *      运行时、构建、QA 全都不报，只有 IDE 会标红。
 *
 * 明确不覆盖：no-undef / no-unused-vars / no-dupe-args / no-duplicate-case /
 * no-unreachable（需要真正的语义分析，手写容易误报，宁可不做）。
 *
 * 用法：在工程根目录 `npm run lint`，或直接 `node tools/lint-web.mjs`
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// 独立工程：tools/ 就在工程根目录下，src/ 与 vite.config.js 都在根目录里
const REPO_ROOT = path.resolve(HERE, "..");
const WEB_ROOT = REPO_ROOT;
const SRC_ROOT = path.join(REPO_ROOT, "src");
const SKIP_DIRS = new Set(["node_modules", "dist", ".vite", "mock"]);

/* ───────────────────────── 文件收集 ───────────────────────── */

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

const files = [...walk(SRC_ROOT)];
const viteConfig = path.join(WEB_ROOT, "vite.config.js");
if (fs.existsSync(viteConfig)) files.push(viteConfig);

/* ───────────────────────── 词法扫描 ───────────────────────── */

// `{` 前面是这些 token 才算对象字面量。
// 注意不能包含 "=>"：箭头函数的函数体是块，不是对象（`(b) => { if (..) }` 会误判）。
const OBJECT_PREV = new Set(["=", "(", ",", ":", "[", "?", "return", "||", "&&", "??", "+", "-", "!", "..."]);

const isIdStart = (c) => /[A-Za-z_$]/.test(c);
const isIdPart = (c) => /[A-Za-z0-9_$]/.test(c);

/** 极简 tokenizer：够用来定位对象字面量的直接成员，不追求完整 ES 语法 */
function tokenize(src) {
  const tokens = [];
  const stack = []; // 花括号类型栈：object | block
  let i = 0;
  let line = 1;
  let col = 1;
  let prev = null; // 上一个有效 token

  const advance = (k = 1) => {
    for (let j = 0; j < k; j++) {
      if (src[i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };
  const lastMeaningful = () => prev;

  while (i < src.length) {
    const c = src[i];

    if (c === "\n") {
      advance();
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      advance();
      continue;
    }

    // 注释
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") advance();
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      advance(2);
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) advance();
      advance(2);
      continue;
    }

    // 字符串
    if (c === "'" || c === '"') {
      const quote = c;
      const startLine = line;
      const startCol = col;
      advance();
      let value = "";
      while (i < src.length && src[i] !== quote) {
        if (src[i] === "\\") {
          value += src[i + 1] ?? "";
          advance(2);
          continue;
        }
        value += src[i];
        advance();
      }
      advance();
      prev = { type: "string", value, line: startLine, col: startCol };
      tokens.push(prev);
      continue;
    }

    // 模板字符串：整体跳过（${} 里的代码不参与重复键检查，属于已知取舍）
    if (c === "`") {
      advance();
      while (i < src.length && src[i] !== "`") {
        if (src[i] === "\\") {
          advance(2);
          continue;
        }
        advance();
      }
      advance();
      prev = { type: "template", value: "", line, col };
      tokens.push(prev);
      continue;
    }

    // 正则字面量：/ 前面不是「值」时视为正则
    if (c === "/") {
      const before = lastMeaningful();
      const isValue = before && (before.type === "ident" || before.type === "number" || before.type === "string" || before.value === ")" || before.value === "]");
      if (!isValue) {
        const startLine = line;
        const startCol = col;
        advance();
        let inClass = false;
        while (i < src.length) {
          const ch = src[i];
          if (ch === "\\") {
            advance(2);
            continue;
          }
          if (ch === "[") inClass = true;
          else if (ch === "]") inClass = false;
          else if (ch === "/" && !inClass) {
            advance();
            break;
          } else if (ch === "\n") break;
          advance();
        }
        while (i < src.length && isIdPart(src[i])) advance(); // 正则 flag
        prev = { type: "regex", value: "", line: startLine, col: startCol };
        tokens.push(prev);
        continue;
      }
    }

    // 标识符 / 关键字
    if (isIdStart(c)) {
      const startLine = line;
      const startCol = col;
      let value = "";
      while (i < src.length && isIdPart(src[i])) {
        value += src[i];
        advance();
      }
      prev = { type: "ident", value, line: startLine, col: startCol };
      tokens.push(prev);
      continue;
    }

    // 数字
    if (/[0-9]/.test(c)) {
      const startLine = line;
      const startCol = col;
      let value = "";
      while (i < src.length && /[0-9a-fA-FxXoObBeE._n]/.test(src[i])) {
        value += src[i];
        advance();
      }
      prev = { type: "number", value, line: startLine, col: startCol };
      tokens.push(prev);
      continue;
    }

    // 标点
    const two = src.slice(i, i + 2);
    const three = src.slice(i, i + 3);
    const startLine = line;
    const startCol = col;
    if (three === "...") {
      advance(3);
      prev = { type: "punct", value: "...", line: startLine, col: startCol };
      tokens.push(prev);
      continue;
    }
    if (["=>", "||", "&&", "??", "?.", "==", "!=", ">=", "<=", "**"].includes(two)) {
      advance(2);
      prev = { type: "punct", value: two, line: startLine, col: startCol };
      tokens.push(prev);
      continue;
    }
    if ("{}()[],:;=+-*/%!?<>|&^~".includes(c)) {
      advance();
      prev = { type: "punct", value: c, line: startLine, col: startCol };
      tokens.push(prev);
      continue;
    }

    // 未知字符（中文注释外的符号等）：跳过
    advance();
  }

  return tokens;
}

/* ───────────────────────── 重复键检查 ───────────────────────── */

const KEY_MODIFIERS = new Set(["get", "set", "async"]);

/** tokens[k] 是标识符，判断它后面是不是「方法简写」：`name(params) {` */
function isMethodKey(tokens, k) {
  if (!tokens[k + 1] || tokens[k + 1].value !== "(") return false;
  let depth = 0;
  for (let j = k + 1; j < tokens.length; j++) {
    const v = tokens[j].value;
    if (v === "(") depth++;
    else if (v === ")") {
      depth--;
      if (depth === 0) return !!tokens[j + 1] && tokens[j + 1].value === "{";
    }
  }
  return false;
}

function findDuplicateKeys(src) {
  const tokens = tokenize(src);
  const problems = [];
  // 每一层括号都压栈：只有「栈顶正好是对象字面量」时才可能读到键，
  // 这样数组/函数调用里的逗号不会把对象的成员边界搞乱。
  const frames = [];
  const top = () => frames[frames.length - 1] || null;

  const pushKey = (frame, name, tok) => {
    const key = String(name);
    if (frame.keys.has(key)) {
      const first = frame.keys.get(key);
      problems.push({ name: key, line: tok.line, col: tok.col, firstLine: first.line });
    } else {
      frame.keys.set(key, tok);
    }
  };

  for (let k = 0; k < tokens.length; k++) {
    const tok = tokens[k];
    const prevTok = tokens[k - 1] || null;
    const nextTok = tokens[k + 1] || null;
    const v = tok.value;

    if (tok.type === "punct") {
      if (v === "{") {
        const before = prevTok ? prevTok.value : null;
        const isObject = before === null || OBJECT_PREV.has(before);
        frames.push({ type: isObject ? "object" : "block", keys: isObject ? new Map() : null, expectKey: isObject });
        continue;
      }
      if (v === "(") {
        frames.push({ type: "paren" });
        continue;
      }
      if (v === "[") {
        frames.push({ type: "bracket" });
        continue;
      }
      if (v === "}" || v === ")" || v === "]") {
        frames.pop();
        continue;
      }

      const frame = top();
      if (!frame || frame.type !== "object") continue;
      if (v === ",") {
        frame.expectKey = true;
        continue;
      }
      frame.expectKey = false;
      continue;
    }

    // 下面都是「值」类 token（ident / string / number）
    const frame = top();
    if (!frame || frame.type !== "object" || !frame.expectKey) continue;

    // a: value
    if (nextTok && nextTok.value === ":") {
      pushKey(frame, v, tok);
      frame.expectKey = false;
      continue;
    }
    // a(...) { ... }
    if (tok.type === "ident" && isMethodKey(tokens, k)) {
      pushKey(frame, v, tok);
      frame.expectKey = false;
      continue;
    }
    // 简写属性 { a, b }
    if (tok.type === "ident" && nextTok && (nextTok.value === "," || nextTok.value === "}")) {
      pushKey(frame, v, tok);
      frame.expectKey = false;
      continue;
    }
    // get / set / async foo() {}
    if (tok.type === "ident" && KEY_MODIFIERS.has(v) && nextTok && nextTok.type === "ident" && isMethodKey(tokens, k + 1)) {
      pushKey(frame, nextTok.value, nextTok);
      frame.expectKey = false;
      continue;
    }
    frame.expectKey = false;
  }

  return problems;
}

/* ───────────────────────── 语法检查（node --check） ───────────────────────── */

function checkSyntax(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--check", file], { cwd: WEB_ROOT });
    let err = "";
    child.stderr.on("data", (d) => (err += d.toString()));
    child.on("close", (code) => resolve(code === 0 ? null : err.trim()));
  });
}

/* ───────────────────────── 主流程 ───────────────────────── */

const report = [];

for (const file of files) {
  const rel = path.relative(REPO_ROOT, file).replace(/\\/g, "/");
  const src = fs.readFileSync(file, "utf8");

  const syntaxErr = await checkSyntax(file);
  if (syntaxErr) {
    report.push(`${rel}:0:0  syntax: ${syntaxErr.split("\n").slice(0, 3).join(" ")}`);
    continue;
  }

  for (const p of findDuplicateKeys(src)) {
    report.push(`${rel}:${p.line}:${p.col}  no-dupe-keys: 重复的键 "${p.name}"（首次出现在第 ${p.firstLine} 行）`);
  }
}

if (report.length) {
  console.error(report.join("\n"));
  console.error(`\n✗ ${report.length} 个问题，扫描 ${files.length} 个文件`);
  process.exit(1);
}

console.log(`✓ ${files.length} 个文件，无语法错误、无重复键`);
