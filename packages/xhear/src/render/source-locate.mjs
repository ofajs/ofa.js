/**
 * 模板源码定位（调试辅助）：把"哪条表达式求值失败"映射回源文件的行列。
 *
 * 为什么不在编译器里埋点：模板是浏览器解析的 HTML 字符串，DOM 不保留
 * 源码位置；而编译入口拿到的 temp 可能来自 fetch、也可能是 .mjs 里的
 * 内联串，编译器本身没有"文件原文"这个概念。所以这里反过来做——上层
 * 框架把文件原文登记进来（ofa.js 的 drawUrl 对每个 page/component HTML
 * 登记一次），报错时按"表达式原文"在原文里检索行列。
 *
 * 登记**不依赖 #debug**：只保存字符串引用（不复制、不预处理），行列索引
 * 在第一次报错时才构建——正常渲染零开销。#debug 仍然只负责 sourcemap
 * 生成（那是编译期成本，两者不是一回事）。
 *
 * 定位是文本检索 + 启发式过滤，不是精确 sourcemap：
 * - 同一表达式在一份文件里出现多次时返回多个候选（带行号与代码帧），
 *   由开发者按上下文选；宁可能给多行，不给错误的一行；
 * - 检索前把注释、script、code 内容涂成等长空白，避免把 JS 字符串里
 *   的同款文本当成模板表达式（code 内容编译期同样被保护，不参与渲染）。
 *
 * 只在上层框架登记过源码时生效；纯 xhear 环境未登记时所有接口安全返回空。
 */

/**
 * path → { text, lines, lineStarts, masked }
 * 登记时只存 text（引用）；lines/masked 在首次定位时才构建（见 ensureIndex）
 */
const sources = new Map();

const hasDocument = typeof document !== "undefined";

/** 解析为绝对地址（用于宽松匹配 PATH 与登记 key 的写法差异） */
const toAbsolute = (path) => {
  const str = String(path);

  if (!hasDocument) {
    return str;
  }

  try {
    return new URL(str, document.baseURI).href;
  } catch {
    return str;
  }
};

/**
 * 登记一份模板源文件（页面/组件文件原文）。同一地址只登记首次，
 * 重复加载不会刷新（开发期文件变了刷新页面即重来）。
 * 只保留字符串引用：索引懒构建，未出现报错的文件不会产生任何副本。
 */
export const registerTemplateSource = (path, text) => {
  if (!path || typeof text !== "string") {
    return;
  }

  const key = String(path);

  if (sources.has(key)) {
    return;
  }

  const entry = { text, lines: null, lineStarts: null, masked: null };
  sources.set(key, entry);

  const absolute = toAbsolute(key);

  if (absolute !== key && !sources.has(absolute)) {
    sources.set(absolute, entry);
  }
};

/** 去掉 query/hash：页面加载地址与 PATH 可能只差这些片段 */
const withoutQuery = (str) => str.replace(/[?#].*$/, "");

/** 取已登记的源文件；找不到返回 null */
const getTemplateSource = (path) => {
  if (!path) {
    return null;
  }

  const key = String(path);
  const bare = withoutQuery(key);

  return (
    sources.get(key) ||
    sources.get(toAbsolute(key)) ||
    sources.get(bare) ||
    sources.get(toAbsolute(bare)) ||
    null
  );
};

/** 渲染数据所属的源文件地址（组件用 PATH，页面用 src，fill 项沿 $host 找） */
const getRenderSourcePath = (data) => {
  if (!data) {
    return "";
  }

  try {
    return data.$host?.PATH || data.PATH || "";
  } catch {
    return "";
  }
};

/** 懒构建行列索引、遮蔽文本与标签区间（只在第一次定位时执行一次） */
const ensureIndex = (entry) => {
  if (entry.lines) {
    return entry;
  }

  const lines = entry.text.split("\n");
  const lineStarts = [];
  let offset = 0;

  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }

  entry.lines = lines;
  entry.lineStarts = lineStarts;
  entry.masked = maskNoise(entry.text);
  entry.tags = buildTagRanges(entry.masked);

  return entry;
};

/**
 * 把注释、script 内容、code 内容替换为等长空白（保留换行），
 * 索引与原文一一对应，检索时天然跳过这些区域。
 */
const maskNoise = (text) =>
  text.replace(
    /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script\s*>|<code\b[\s\S]*?<\/code\s*>/gi,
    (chunk) => chunk.replace(/[^\n]/g, " "),
  );

// 属性名 + 引号值（双引号或单引号；表达式里出现另一种引号也算原文）
const ATTR_RE = /([^\s"'=<>\/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const TEXT_RE = /\{\{([\s\S]+?)\}\}/g;

const ENTITY_RE = /&(?:quot|#39|apos|lt|gt|amp);/g;
const ENTITIES = {
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
};

/** 属性值实体解码（只用于比较：DOM 解析后的值与源码原文可能差实体） */
const decodeEntities = (str) =>
  str.includes("&") ? str.replace(ENTITY_RE, (m) => ENTITIES[m] || m) : str;

/** 0-based 偏移 → { line（1-based）, column（1-based） } */
const posOf = (src, index) => {
  const { lineStarts } = src;
  let low = 0;
  let high = lineStarts.length - 1;

  while (low < high) {
    const mid = (low + high + 1) >> 1;

    if (lineStarts[mid] <= index) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  return { line: low + 1, column: index - lineStarts[low] + 1 };
};

const toHit = (src, start, length, tag) => {
  const { line, column } = posOf(src, start);

  return { start, length, line, column, tag };
};

/** 表达式首尾空白在断言/插入符里没有意义，定位时收拢到第一个有效字符 */
const exprSpan = (expr) => {
  const trimmed = expr.trim();

  if (!trimmed) {
    return { lead: 0, length: expr.length };
  }

  return {
    lead: expr.length - expr.replace(/^\s+/, "").length,
    length: trimmed.length,
  };
};

/** 正文按纯文本处理的标签：内部可能出现 < > 但不是标签语法 */
const RAW_TEXT_TAGS = new Set(["style", "textarea", "title"]);

/** 取开始标签上的某个属性值（用于 id 收窄） */
const attrOf = (head, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(head);
  return m ? m[1] ?? m[2] : "";
};

/**
 * 扫描出全部开始标签的区间（引号感知）。
 *
 * 不能简单用 lastIndexOf("<") / indexOf(">")：属性值里的 `>`、`<`
 * （如 :class="a > b"）会把标签边界算错，导致后面同标签上的指令定位失败。
 * 这里线性扫一遍，属性值内的引号包住的内容原样跳过。
 */
const buildTagRanges = (masked) => {
  const ranges = [];
  const len = masked.length;
  let i = 0;

  while (i < len) {
    const lt = masked.indexOf("<", i);

    if (lt === -1) {
      break;
    }

    const next = masked[lt + 1];

    // 注释/声明/闭合标签，以及正文里落单的 "<"
    if (next === "!" || next === "?" || next === "/") {
      i = lt + 1;
      continue;
    }

    const nameMatch = /^<([a-zA-Z][\w:-]*)/.exec(masked.slice(lt, lt + 64));

    if (!nameMatch) {
      i = lt + 1;
      continue;
    }

    const tagName = nameMatch[1].toLowerCase();
    let j = lt + nameMatch[0].length;
    let quote = "";
    let end = -1;

    for (; j < len; j++) {
      const ch = masked[j];

      if (quote) {
        if (ch === quote) {
          quote = "";
        }
        continue;
      }

      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }

      if (ch === ">") {
        end = j;
        break;
      }

      if (ch === "<") {
        // 标签没闭合（输入残缺），退回从下一个 < 重新扫描
        break;
      }
    }

    if (end === -1) {
      i = lt + 1;
      continue;
    }

    ranges.push({
      start: lt,
      end,
      name: tagName,
      head: masked.slice(lt, end),
    });

    i = end + 1;

    // style/textarea/title 的正文按原文跳过，避免其中的 < 被误认成标签
    if (RAW_TEXT_TAGS.has(tagName)) {
      const close = new RegExp(`</${tagName}\\s*>`, "i").exec(
        masked.slice(i),
      );

      if (close) {
        i += close.index + close[0].length;
      }
    }
  }

  return ranges;
};

/** 取偏移所在的开始标签信息；正文位置返回 null（标签区间二分查找） */
const tagAt = (src, index) => {
  const ranges = src.tags || (src.tags = buildTagRanges(src.masked));
  let low = 0;
  let high = ranges.length - 1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const range = ranges[mid];

    if (index < range.start) {
      high = mid - 1;
    } else if (index > range.end) {
      low = mid + 1;
    } else {
      return {
        name: range.name,
        id: attrOf(range.head, "id"),
      };
    }
  }

  return null;
};

/** 属性指令表达式（:prop / attr:name / on:click …）的全部出现位置 */
const collectAttrHits = (src, attrName, expr) => {
  const hits = [];
  const { masked } = src;

  ATTR_RE.lastIndex = 0;

  let match;

  while ((match = ATTR_RE.exec(masked))) {
    if (match[1] !== attrName) {
      continue;
    }

    const raw = match[2] !== undefined ? match[2] : match[3];

    if (raw !== expr && decodeEntities(raw) !== expr) {
      continue;
    }

    const tag = tagAt(src, match.index);

    if (!tag) {
      continue;
    }

    // 值在本行内的起点：匹配尾巴是「值 + 闭合引号」
    const span = exprSpan(expr);
    const valueStart = match.index + match[0].length - raw.length - 1;
    hits.push(toHit(src, valueStart + span.lead, span.length, tag));
  }

  return hits;
};

/** {{expr}} 文本插值的全部出现位置 */
const collectTextHits = (src, expr) => {
  const hits = [];
  const { masked } = src;

  TEXT_RE.lastIndex = 0;

  let match;

  while ((match = TEXT_RE.exec(masked))) {
    if (match[1] !== expr) {
      continue;
    }

    // 属性值里的 {{}} 不是文本插值（只有文本节点会被编译），跳过
    if (tagAt(src, match.index)) {
      continue;
    }

    // 标记节点从 {{ 之后开始，源码里的 {{ 是两个字符
    const span = exprSpan(expr);
    hits.push(toHit(src, match.index + 2 + span.lead, span.length));
  }

  return hits;
};

/** style 里 data(expr) 的全部出现位置 */
const collectStyleHits = (src, expr) => {
  const needle = `data(${expr})`;
  const hits = [];
  let index = src.masked.indexOf(needle);

  const span = exprSpan(expr);

  while (index > -1) {
    hits.push(toHit(src, index + 5 + span.lead, span.length));
    index = src.masked.indexOf(needle, index + needle.length);
  }

  return hits;
};

/**
 * 按运行时元素过滤候选：属性指令优先选"标签名 + id 都吻合"的出现位置。
 * 一个都不吻合时退回全部候选（过滤只用于收窄，不用于淘汰）。
 */
const filterByElement = (hits, el) => {
  const ele = el && el.nodeType === 3 ? el.parentNode : el;

  if (!ele || !ele.tagName) {
    return hits;
  }

  const tagName = ele.tagName.toLowerCase();
  const id = ele.id || "";

  const matched = hits.filter(
    (hit) => hit.tag && hit.tag.name === tagName && (!id || hit.tag.id === id),
  );

  return matched.length ? matched : hits;
};

const collectHits = (src, site) => {
  if (site.kind === "text") {
    return collectTextHits(src, site.expr);
  }

  if (site.kind === "style") {
    return collectStyleHits(src, site.expr);
  }

  // 与 compile 的命名一致：prop 动作的模板写法是裸的 `:key`，
  // 其余动作是 `action:key`（attr:name / on:click / sync:prop …）
  const attrName = `${site.name === "prop" ? "" : site.name}:${site.key}`;

  return collectAttrHits(src, attrName, site.expr);
};

/**
 * 定位表达式在源文件中的位置。
 *
 * @param {object} data 渲染数据（用于取 PATH / src）
 * @param {{kind:"attr"|"text"|"style", name?:string, key?:string, expr:string}} site
 * @param {Node} [el] 运行时元素/文本节点（收窄候选）
 * @returns {{path:string, hits:Array<object>}|null} 未登记源码或没找到时为 null
 */
export const locateExpr = (data, site, el) => {
  const path = getRenderSourcePath(data);
  const src = getTemplateSource(path);

  if (!src) {
    return null;
  }

  ensureIndex(src);

  const hits = filterByElement(collectHits(src, site), el);

  if (!hits.length) {
    return null;
  }

  return { path: String(path), src, hits };
};

/** 制表符按两空格展开：代码帧与插入符用同一套宽度，保证对齐 */
const expandTabs = (str) => str.replace(/\t/g, "  ");

// 东亚宽字符（渲染宽度 2）的粗略区间：只用于插入符对齐
const isWideCode = (code) =>
  (code >= 0x1100 && code <= 0x115f) ||
  (code >= 0x2e80 && code <= 0xa4cf) ||
  (code >= 0xac00 && code <= 0xd7a3) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0xfe30 && code <= 0xfe6f) ||
  (code >= 0xff00 && code <= 0xff60) ||
  (code >= 0xffe0 && code <= 0xffe6) ||
  (code >= 0x1f300 && code <= 0x1f64f) ||
  (code >= 0x1f900 && code <= 0x1f9ff) ||
  (code >= 0x20000 && code <= 0x3fffd);

/** 字符串的终端显示宽度（宽字符/emoji 记 2） */
const displayWidth = (str) => {
  let width = 0;

  for (const char of str) {
    width += isWideCode(char.codePointAt(0)) ? 2 : 1;
  }

  return width;
};

/** 单条命中 → `at url:line:col` + 带插入符的代码帧 */
const formatHit = ({ path, src }, hit) => {
  const lineText = expandTabs(src.lines[hit.line - 1] || "").replace(/\s+$/, "");
  const width = String(hit.line).length;
  const gutter = " ".repeat(width);
  const at = `at ${path}:${hit.line}:${hit.column}`;

  // 插入符前的显示宽度：同一行内、表达式起点之前的原始文本
  const rawPrefix = (src.lines[hit.line - 1] || "").slice(0, hit.column - 1);
  const caretPad = displayWidth(expandTabs(rawPrefix));
  // 跨行表达式只标到本行行尾；上限 80 防止超长表达式刷屏
  const room = Math.max(1, displayWidth(lineText) - caretPad);
  const caretLen = Math.max(1, Math.min(hit.length, 80, room));

  return [
    at,
    `  > ${String(hit.line).padStart(width)} | ${lineText}`,
    `    ${gutter} | ${" ".repeat(caretPad)}${"^".repeat(caretLen)}`,
  ].join("\n");
};

/**
 * ReferenceError 专项提示：stanz 不存储 undefined，数据键缺省时 with(data)
 * 必然 ReferenceError——这是最常见的模板报错成因，直接说清楚省一轮排查。
 */
const describeReferenceHint = (data, error) => {
  const message = error && error.message;

  if (!error || error.name !== "ReferenceError" || typeof message !== "string") {
    return "";
  }

  const match = /^([A-Za-z_$][\w$]*) is not defined/.exec(message);

  if (!match) {
    return "";
  }

  const name = match[1];
  let inData = false;

  try {
    inData = !!data && name in data;
  } catch {
    inData = true;
  }

  if (inData) {
    return "";
  }

  return `"${name}" is not present in the render data — stanz does not store undefined values; initialize it (e.g. ${name}: null).`;
};

/**
 * 组装报错补充段：源码定位（若登记过） + ReferenceError 提示。
 * 返回空串表示没有可补充的信息。
 */
export const describeExprError = ({ data, site, el, error }) => {
  const parts = [];
  const located = locateExpr(data, site, el);

  if (located) {
    const { hits } = located;
    const shown = hits.slice(0, 3);

    if (hits.length > 1) {
      parts.push(
        `${hits.length} matches of this expression in the template source:`,
      );
    }

    shown.forEach((hit) => {
      parts.push(formatHit(located, hit));
    });

    if (hits.length > shown.length) {
      parts.push(`  (${hits.length - shown.length} more match(es) omitted)`);
    }
  } else {
    // 定位不了时说清原因：最怕的是"以为开了定位、其实没登记"的静默降级
    const path = getRenderSourcePath(data);

    if (path && !getTemplateSource(path)) {
      parts.push(
        `(no template source registered for "${path}" — templates inlined in .mjs files cannot be mapped back to a line)`,
      );
    } else if (path) {
      parts.push(
        `(the registered source of "${path}" does not contain this expression — reload if the file changed)`,
      );
    }
  }

  const hint = describeReferenceHint(data, error);

  if (hint) {
    parts.push(hint);
  }

  return parts.join("\n");
};
