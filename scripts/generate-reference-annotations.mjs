import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const root = path.resolve("..");
const thesisDir = path.join(root, "docs", "thesis");
const bibPath = path.join(thesisDir, "biblio.bib");
const outputPath = path.join("src", "referenceAnnotations.generated.js");
const pageOverridesPath = path.join("scripts", "reference-page-overrides.json");
const pathOverridesPath = path.join("scripts", "reference-path-overrides.local.json");
const downloadsDir = process.env.USERPROFILE
  ? path.join(process.env.USERPROFILE, "Downloads")
  : process.env.HOME
    ? path.join(process.env.HOME, "Downloads")
    : "";
const pdfTextCacheDir = path.join(".cache", "reference-text");
const execFileAsync = promisify(execFile);

let manualPdfPaths = {};

const includeOrder = [
  "capitulos/capitulo1_introduccion.tex",
  "capitulos/capitulo2_algebra_lineal.tex",
  "capitulos/capitulo5_convolucion.tex",
  "capitulos/capitulo3_fourier.tex",
  "capitulos/capitulo4_laplace.tex",
  "capitulos/capitulo6_gpu.tex",
  "capitulos/capitulo7_pipeline.tex",
  "capitulos/capitulo8_materiales.tex",
  "capitulos/capitulo8_conclusiones.tex"
];

const colors = [
  "#58a6ff",
  "#8bdb81",
  "#f2cc60",
  "#ff9b72",
  "#d2a8ff",
  "#79c0ff",
  "#ffa657"
];

const queryStopWords = new Set([
  "a",
  "al",
  "and",
  "ante",
  "as",
  "asi",
  "book",
  "cada",
  "capitulo",
  "chapter",
  "cite",
  "como",
  "con",
  "cuando",
  "de",
  "del",
  "desde",
  "donde",
  "dos",
  "el",
  "en",
  "entre",
  "es",
  "esta",
  "este",
  "estos",
  "for",
  "from",
  "figure",
  "grafica",
  "graficacion",
  "graphics",
  "hacia",
  "in",
  "item",
  "items",
  "la",
  "las",
  "los",
  "mas",
  "matematica",
  "matematicas",
  "mediante",
  "para",
  "por",
  "que",
  "referencia",
  "referencias",
  "se",
  "segun",
  "sobre",
  "su",
  "sus",
  "the",
  "to",
  "table",
  "una",
  "uno",
  "using",
  "with",
  "y"
]);

const technicalSynonyms = {
  algebra: ["linear"],
  animacion: ["animation"],
  aplicaciones: ["applications"],
  camara: ["camera", "view"],
  convolucion: ["convolution", "kernel", "filter"],
  convoluciones: ["convolution", "kernels", "filters"],
  coordenadas: ["coordinates"],
  difusa: ["diffuse"],
  especular: ["specular"],
  fragmento: ["fragment", "pixel"],
  fragmentos: ["fragments", "pixels"],
  frecuencia: ["frequency"],
  frecuencias: ["frequencies"],
  gpu: ["graphics", "hardware", "parallel"],
  iluminacion: ["lighting", "illumination", "shading"],
  imagen: ["image"],
  imagenes: ["images"],
  laplace: ["transfer", "system", "impulse"],
  matriz: ["matrix"],
  matrices: ["matrix", "matrices", "transform"],
  memoria: ["memory"],
  mipmap: ["mipmap", "texture"],
  mipmapping: ["mipmap", "texture"],
  modelo: ["model"],
  normal: ["normal"],
  normales: ["normals"],
  opengl: ["shader", "pipeline", "vertex", "fragment"],
  pixel: ["pixel", "fragment"],
  pixeles: ["pixels", "fragments"],
  posicion: ["position"],
  posiciones: ["positions"],
  procesamiento: ["processing"],
  proyeccion: ["projection", "perspective"],
  renderizado: ["rendering"],
  ruido: ["noise", "procedural"],
  shader: ["shader"],
  shaders: ["shaders"],
  sombreado: ["shading"],
  sombreador: ["shader"],
  sombreadores: ["shaders"],
  textura: ["texture"],
  texturas: ["textures"],
  transformacion: ["transformation", "transform"],
  transformaciones: ["transformations", "transforms"],
  vertice: ["vertex"],
  vertices: ["vertices", "vertex"],
  vista: ["view"]
};

function parseBibEntries(source) {
  const entries = [];
  let i = 0;

  while (i < source.length) {
    const at = source.indexOf("@", i);
    if (at === -1) break;
    const typeMatch = source.slice(at).match(/^@([A-Za-z]+)\s*\{/);
    if (!typeMatch) {
      i = at + 1;
      continue;
    }

    let pos = at + typeMatch[0].length;
    const keyEnd = source.indexOf(",", pos);
    if (keyEnd === -1) break;
    const type = typeMatch[1].toLowerCase();
    const key = source.slice(pos, keyEnd).trim();
    pos = keyEnd + 1;

    let depth = 1;
    let body = "";
    while (pos < source.length && depth > 0) {
      const ch = source[pos];
      if (ch === "{") depth += 1;
      if (ch === "}") depth -= 1;
      if (depth > 0) body += ch;
      pos += 1;
    }

    entries.push({ type, key, fields: parseFields(body) });
    i = pos;
  }

  return entries;
}

function parseFields(body) {
  const fields = {};
  let i = 0;

  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i])) i += 1;
    const nameMatch = body.slice(i).match(/^([A-Za-z][A-Za-z0-9_-]*)\s*=/);
    if (!nameMatch) {
      i += 1;
      continue;
    }

    const name = nameMatch[1].toLowerCase();
    i += nameMatch[0].length;
    while (i < body.length && /\s/.test(body[i])) i += 1;

    let value = "";
    if (body[i] === "{") {
      const parsed = readBalanced(body, i, "{", "}");
      value = parsed.value;
      i = parsed.next;
    } else if (body[i] === '"') {
      const parsed = readBalanced(body, i, '"', '"');
      value = parsed.value;
      i = parsed.next;
    } else {
      const start = i;
      while (i < body.length && body[i] !== ",") i += 1;
      value = body.slice(start, i);
    }

    fields[name] = cleanTex(value.trim());
  }

  return fields;
}

function readBalanced(text, start, open, close) {
  let i = start + 1;
  let depth = open === close ? 0 : 1;
  let value = "";

  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      value += ch + text[i + 1];
      i += 2;
      continue;
    }
    if (open !== close && ch === open) depth += 1;
    if (ch === close) {
      if (open === close || depth === 1) {
        return { value, next: i + 1 };
      }
      depth -= 1;
    }
    value += ch;
    i += 1;
  }

  return { value, next: i };
}

function cleanTex(value) {
  const replacements = [
    [/\\'\{a\}|\\'a|\{\\'a\}/g, "á"],
    [/\\'\{e\}|\\'e|\{\\'e\}/g, "é"],
    [/\\'\{i\}|\\'i|\{\\'i\}/g, "í"],
    [/\\'\{o\}|\\'o|\{\\'o\}/g, "ó"],
    [/\\'\{u\}|\\'u|\{\\'u\}/g, "ú"],
    [/\\'\{A\}|\\'A|\{\\'A\}/g, "Á"],
    [/\\'\{E\}|\\'E|\{\\'E\}/g, "É"],
    [/\\'\{I\}|\\'I|\{\\'I\}/g, "Í"],
    [/\\'\{O\}|\\'O|\{\\'O\}/g, "Ó"],
    [/\\'\{U\}|\\'U|\{\\'U\}/g, "Ú"],
    [/\\~\{n\}|\\~n|\{\\~n\}/g, "ñ"],
    [/\\~\{N\}|\\~N|\{\\~N\}/g, "Ñ"],
    [/\\"?\{o\}|\{\\"o\}/g, "ö"],
    [/\\"?\{a\}|\{\\"a\}/g, "ä"],
    [/\\i/g, "i"],
    [/\\&/g, "&"],
    [/\\_/g, "_"],
    [/\\-/g, "-"],
    [/--/g, "-"],
    [/\\textit\{([^{}]*)\}/g, "$1"],
    [/\\emph\{([^{}]*)\}/g, "$1"],
    [/\\textbf\{([^{}]*)\}/g, "$1"]
  ];

  let out = value;
  for (const [pattern, replacement] of replacements) out = out.replace(pattern, replacement);
  return out
    .replace(/[{}]/g, "")
    .replace(/\\([A-Za-z]+)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTopLevelGroups(text, start = 0) {
  const groups = [];
  let i = start;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open === -1) break;
    const parsed = readBalanced(text, open, "{", "}");
    groups.push(parsed.value);
    i = parsed.next;
  }
  return groups;
}

function romanToInt(roman) {
  const values = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  let total = 0;
  let prev = 0;
  for (const ch of roman.toLowerCase().split("").reverse()) {
    const value = values[ch] || 0;
    total += value < prev ? -value : value;
    prev = Math.max(prev, value);
  }
  return total;
}

function printedToPhysical(pageText) {
  const roman = pageText.match(/\\es@scroman\s*\{([^}]+)\}/);
  if (roman) return romanToInt(roman[1]) + 1;

  const number = Number.parseInt(pageText.replace(/[^\d]/g, ""), 10);
  if (Number.isFinite(number)) return number + 8;
  return 1;
}

async function parseAnchors(texRelative) {
  const texPath = path.join(thesisDir, texRelative);
  const auxPath = texPath.replace(/\.tex$/i, ".aux");
  const tex = await readFile(texPath, "utf8");
  const lines = tex.split(/\r?\n/);
  const anchors = [];

  lines.forEach((line, index) => {
    const match = line.match(/^\s*\\(chapter|section|subsection|subsubsection)(\*)?\{(.+)\}/);
    if (!match) return;
    anchors.push({
      line: index + 1,
      level: match[1],
      starred: Boolean(match[2]),
      title: cleanTex(match[3]),
      page: 1
    });
  });

  try {
    const aux = await readFile(auxPath, "utf8");
    const pageEntries = aux
      .split(/\r?\n/)
      .filter((line) => line.includes("\\@writefile{toc}"))
      .map((line) => {
        const idx = line.indexOf("\\contentsline");
        const groups = parseTopLevelGroups(line, idx);
        return groups[2] ? printedToPhysical(groups[2]) : null;
      })
      .filter(Boolean);

    let pageIndex = 0;
    let lastPage = pageEntries[0] || 1;
    for (const anchor of anchors) {
      if (!anchor.starred && pageIndex < pageEntries.length) {
        anchor.page = pageEntries[pageIndex];
        lastPage = anchor.page;
        pageIndex += 1;
      } else {
        anchor.page = lastPage;
      }
    }
  } catch {
    // Keep fallback page 1 if the aux file is not available yet.
  }

  return { texPath, texRelative, lines, anchors };
}

function citationKeysFromLine(line) {
  const keys = [];
  const citationRegex =
    /\\(?:cite|parencite|textcite|autocite|footcite|supercite|citep|citet)\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]+)\}/g;
  let match;
  while ((match = citationRegex.exec(line))) {
    for (const key of match[1].split(",")) {
      const trimmed = key.trim();
      if (trimmed) keys.push(trimmed);
    }
  }
  return keys;
}

function cleanLatexForSearch(value) {
  return cleanTex(value)
    .replace(/\\(?:cite|parencite|textcite|autocite|footcite|supercite|citep|citet)\s*(?:\[[^\]]*\]\s*){0,2}\{[^}]+\}/g, " ")
    .replace(/\$[^$]*\$/g, " ")
    .replace(/\\[A-Za-z]+\*?(?:\[[^\]]*\])?/g, " ")
    .replace(/[{}_^]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractCitationContext(lines, citationIndex) {
  let start = citationIndex;
  let end = citationIndex;

  while (start > 0) {
    const previous = lines[start - 1].trim();
    if (!previous || previous.startsWith("\\section") || previous.startsWith("\\chapter")) break;
    start -= 1;
  }

  while (end < lines.length - 1) {
    const next = lines[end + 1].trim();
    if (!next || next.startsWith("\\section") || next.startsWith("\\chapter")) break;
    end += 1;
  }

  return cleanLatexForSearch(lines.slice(start, end + 1).join(" "));
}

function tokenizeForSearch(value) {
  return cleanLatexForSearch(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4 && !queryStopWords.has(word));
}

function addWeightedTokens(weights, value, weight) {
  for (const token of tokenizeForSearch(value)) {
    weights.set(token, (weights.get(token) || 0) + weight);
    for (const synonym of technicalSynonyms[token] || []) {
      weights.set(synonym, (weights.get(synonym) || 0) + weight * 0.75);
    }
  }
}

function buildReferenceQuery(entry, occurrence, body) {
  const weights = new Map();
  addWeightedTokens(weights, occurrence?.context || "", 4);
  addWeightedTokens(weights, occurrence?.sectionTitle || "", 2.5);
  addWeightedTokens(weights, body || "", 1.4);
  addWeightedTokens(weights, entry.fields.title || "", 0.7);
  addWeightedTokens(weights, entry.fields.journal || entry.fields.booktitle || "", 0.5);

  return [...weights.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 48);
}

function queryPhrases(occurrence) {
  const tokens = tokenizeForSearch(`${occurrence?.sectionTitle || ""} ${occurrence?.context || ""}`);
  const phrases = new Set();

  for (let size = 2; size <= 4; size += 1) {
    for (let i = 0; i <= tokens.length - size; i += 1) {
      const phrase = tokens.slice(i, i + size).join(" ");
      if (phrase.length >= 12) phrases.add(phrase);
    }
  }

  return [...phrases].slice(0, 24);
}

function pageTokenFrequency(text) {
  const tokens = tokenizeForSearch(text);
  const freq = new Map();
  for (const token of tokens) freq.set(token, (freq.get(token) || 0) + 1);
  return { tokens, freq, normalizedText: tokens.join(" ") };
}

function sha1(value) {
  return createHash("sha1").update(value).digest("hex");
}

async function readJsonIfExists(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

async function fileExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function extractPdfPages(referencePath) {
  await mkdir(pdfTextCacheDir, { recursive: true });

  const pdfStat = await stat(referencePath);
  const key = sha1(toPortablePath(referencePath).toLowerCase());
  const cachePath = path.join(pdfTextCacheDir, `${key}.json`);
  const textPath = path.join(pdfTextCacheDir, `${key}.txt`);

  try {
    const cached = JSON.parse(await readFile(cachePath, "utf8"));
    if (
      cached.referencePath === toPortablePath(referencePath) &&
      cached.size === pdfStat.size &&
      cached.mtimeMs === pdfStat.mtimeMs &&
      Array.isArray(cached.pages)
    ) {
      return cached.pages;
    }
  } catch {
    // Cache miss.
  }

  await execFileAsync("pdftotext", ["-layout", "-enc", "UTF-8", referencePath, textPath], {
    timeout: 180000
  });

  const text = await readFile(textPath, "utf8");
  const pages = text.split(/\f/g).map((page) => page.trim());
  await writeFile(
    cachePath,
    JSON.stringify(
      {
        referencePath: toPortablePath(referencePath),
        size: pdfStat.size,
        mtimeMs: pdfStat.mtimeMs,
        pages
      },
      null,
      2
    ),
    "utf8"
  );

  return pages;
}

function scoreReferencePage(pageText, weightedQuery, phrases) {
  const { tokens, freq, normalizedText } = pageTokenFrequency(pageText);
  if (tokens.length < 35) return { score: 0, hits: [] };

  let score = 0;
  const hits = [];

  for (const [term, weight] of weightedQuery) {
    const count = freq.get(term) || 0;
    if (!count) continue;
    const contribution = weight * (1 + Math.log(count));
    score += contribution;
    hits.push({ term, contribution });
  }

  for (const phrase of phrases) {
    if (normalizedText.includes(phrase)) score += 8;
  }

  if (/\b(references|bibliography|bibliografia|works cited|index)\b/i.test(pageText)) {
    score *= 0.35;
  }

  return {
    score: score / Math.sqrt(Math.max(1, tokens.length / 650)),
    hits: hits.sort((a, b) => b.contribution - a.contribution).slice(0, 6)
  };
}

async function inferReferencePage(entry, occurrence, referencePath, body) {
  if (!referencePath) {
    return {
      page: 1,
      confidence: 0,
      reason: "Sin PDF local enlazado.",
      snippet: ""
    };
  }

  const weightedQuery = buildReferenceQuery(entry, occurrence, body);
  if (!weightedQuery.length) {
    return {
      page: 1,
      confidence: 0,
      reason: "Sin contexto textual suficiente para estimar pagina.",
      snippet: ""
    };
  }

  try {
    const pages = await extractPdfPages(referencePath);
    let best = { page: 1, score: 0, hits: [], text: "" };
    let secondScore = 0;
    const phrases = queryPhrases(occurrence);

    pages.forEach((pageText, index) => {
      const scored = scoreReferencePage(pageText, weightedQuery, phrases);
      if (scored.score > best.score) {
        secondScore = best.score;
        best = {
          page: index + 1,
          score: scored.score,
          hits: scored.hits,
          text: pageText
        };
      } else if (scored.score > secondScore) {
        secondScore = scored.score;
      }
    });

    if (best.score <= 0) {
      return {
        page: 1,
        confidence: 0,
        reason: "No se encontraron terminos del contexto dentro del PDF.",
        snippet: ""
      };
    }

    const separation = secondScore > 0 ? Math.min(1.8, best.score / secondScore) : 1.8;
    const confidence = Math.max(
      0.05,
      Math.min(0.98, (best.score / (best.score + 18)) * (0.65 + separation / 4))
    );
    const terms = best.hits.map((hit) => hit.term).join(", ");
    const snippet = cleanLatexForSearch(best.text).slice(0, 260);

    return {
      page: best.page,
      confidence: Number(confidence.toFixed(2)),
      reason: terms ? `Coincidencias principales: ${terms}.` : "Coincidencia por contexto.",
      snippet
    };
  } catch (error) {
    return {
      page: 1,
      confidence: 0,
      reason: `No se pudo indexar el PDF: ${error instanceof Error ? error.message : String(error)}`,
      snippet: ""
    };
  }
}

async function snippetFromReferencePage(referencePath, page) {
  try {
    const pages = await extractPdfPages(referencePath);
    return cleanLatexForSearch(pages[Math.max(0, page - 1)] || "").slice(0, 260);
  } catch {
    return "";
  }
}

async function collectCitationOccurrences() {
  const occurrences = new Map();

  for (const texRelative of includeOrder) {
    const parsed = await parseAnchors(texRelative);
    let currentAnchor = parsed.anchors[0] || { page: 1, title: texRelative };

    parsed.lines.forEach((line, index) => {
      const lineNumber = index + 1;
      const nextAnchor = parsed.anchors
        .filter((anchor) => anchor.line <= lineNumber)
        .at(-1);
      if (nextAnchor) currentAnchor = nextAnchor;

      for (const key of citationKeysFromLine(line)) {
        const item = {
          key,
          page: currentAnchor.page,
          sectionTitle: currentAnchor.title,
          context: extractCitationContext(parsed.lines, index),
          texFile: texRelative,
          texLine: lineNumber
        };
        if (!occurrences.has(key)) occurrences.set(key, []);
        occurrences.get(key).push(item);
      }
    });
  }

  return occurrences;
}

async function collectLocalPdfs() {
  const dirs = [
    path.join(root, "docs", "papers"),
    path.join(root, "convolution"),
    downloadsDir
  ];
  const files = new Set();

  for (const dir of dirs) {
    try {
      for (const filePath of await walkForPdfs(dir)) files.add(toPortablePath(filePath));
    } catch {
      // Optional directory.
    }
  }

  return [...files].sort((a, b) => a.localeCompare(b));
}

async function walkForPdfs(dir) {
  const files = [];
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".git", "target", "dist"].includes(entry.name)) continue;
      files.push(...(await walkForPdfs(filePath)));
    } else if (entry.isFile() && /\.pdf$/i.test(entry.name)) {
      files.push(filePath);
    }
  }

  return files;
}

function toPortablePath(filePath) {
  return filePath.replace(/\\/g, "/");
}

function normalizeForMatch(value) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

function wordsForMatch(value) {
  const stopWords = new Set([
    "a",
    "an",
    "and",
    "as",
    "based",
    "by",
    "con",
    "de",
    "del",
    "el",
    "en",
    "for",
    "from",
    "in",
    "its",
    "la",
    "las",
    "los",
    "of",
    "on",
    "or",
    "para",
    "the",
    "to",
    "using",
    "with",
    "y"
  ]);

  return cleanTex(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4 && !stopWords.has(word));
}

function firstAuthorSurname(author = "") {
  const first = author.split(/\s+and\s+/i)[0] || "";
  if (first.includes(",")) return first.split(",")[0].trim();
  const parts = first.replace(/[{}]/g, "").trim().split(/\s+/);
  return parts.at(-1) || "";
}

function findPdfPath(entry, localPdfs) {
  const manual = manualPdfPaths[entry.key];
  if (manual) return manual;

  const normalizedKey = normalizeForMatch(entry.key);
  const surname = firstAuthorSurname(
    entry.fields.author || entry.fields.editor || entry.fields.organization
  );
  const authorYear = surname ? `${surname}${entry.fields.year || ""}` : "";
  const prefixYear = entry.key.match(/^([A-Za-z]+[0-9]{4})/)?.[1] || "";
  const candidates = [normalizedKey, normalizeForMatch(authorYear), normalizeForMatch(prefixYear)].filter(
    Boolean
  );

  const direct = localPdfs.find((filePath) => {
    const normalizedFile = normalizeForMatch(path.basename(filePath));
    return candidates.some((candidate) => candidate && normalizedFile.includes(candidate));
  });
  if (direct) return direct;

  const titleWords = wordsForMatch(entry.fields.title || "");
  const authorWords = wordsForMatch(firstAuthorSurname(entry.fields.author || ""));
  const year = entry.fields.year || "";
  let best = { score: 0, path: "" };

  for (const filePath of localPdfs) {
    const fileWords = new Set(wordsForMatch(path.basename(filePath, path.extname(filePath))));
    const titleHits = titleWords.filter((word) => fileWords.has(word)).length;
    const authorHits = authorWords.filter((word) => fileWords.has(word)).length;
    const yearHit = year && path.basename(filePath).includes(year) ? 1 : 0;
    const score = titleHits * 2 + authorHits + yearHit;
    const enoughTitle = titleHits >= Math.min(3, titleWords.length);
    const enoughShortTitle = titleWords.length > 0 && titleHits === titleWords.length && score >= 3;

    if ((enoughTitle || enoughShortTitle) && score > best.score) {
      best = { score, path: filePath };
    }
  }

  return best.path;
}

function shortAuthor(author = "") {
  const surname = firstAuthorSurname(author);
  return surname || "Referencia";
}

function referenceLabel(entry) {
  const author = shortAuthor(entry.fields.author || entry.fields.editor || entry.fields.organization);
  const year = entry.fields.year ? ` (${entry.fields.year})` : "";
  return `${author}${year}`;
}

function buildTitle(entry) {
  const label = referenceLabel(entry);
  const title = entry.fields.title || entry.key;
  return `${label}: ${title}`;
}

function buildBody(entry) {
  if (entry.fields.annotation) return entry.fields.annotation;

  const pieces = [];
  if (entry.fields.title) pieces.push(`Referencia bibliografica: ${entry.fields.title}.`);
  if (entry.fields.journal) pieces.push(`Publicada en ${entry.fields.journal}.`);
  if (entry.fields.publisher) pieces.push(`Editorial: ${entry.fields.publisher}.`);
  if (entry.fields.booktitle) pieces.push(`Aparece en ${entry.fields.booktitle}.`);
  return pieces.join(" ");
}

async function main() {
  manualPdfPaths = await readJsonIfExists(pathOverridesPath, {});

  if (!(await fileExists(bibPath))) {
    console.warn(
      `[generate:refs] No existe ${bibPath}. Se conservan las referencias generadas incluidas en src/.`
    );
    return;
  }

  const bib = await readFile(bibPath, "utf8");
  const pageOverrides = await readJsonIfExists(pageOverridesPath, {});
  const entries = parseBibEntries(bib);
  const occurrences = await collectCitationOccurrences();
  const localPdfs = await collectLocalPdfs();
  const citedKeys = new Set(occurrences.keys());

  const includedEntries = entries.filter((entry) => citedKeys.has(entry.key) || entry.fields.annotation);
  const annotations = [];

  for (const [index, entry] of includedEntries.entries()) {
    const firstOccurrence = occurrences.get(entry.key)?.[0];
    const page = firstOccurrence?.page || 103;
    const sectionTitle = firstOccurrence?.sectionTitle || "Bibliografia";
    const referencePath = findPdfPath(entry, localPdfs);
    const body = buildBody(entry);
    const inferredPageMatch = await inferReferencePage(entry, firstOccurrence, referencePath, body);
    const override = pageOverrides[entry.key];
    const overrideSnippet =
      override && override.page && referencePath
        ? await snippetFromReferencePage(referencePath, override.page)
        : "";
    const pageMatch = override
      ? {
          page: override.page || inferredPageMatch.page,
          confidence: override.confidence ?? inferredPageMatch.confidence,
          reason: override.reason || inferredPageMatch.reason,
          snippet: override.snippet || overrideSnippet || inferredPageMatch.snippet
        }
      : inferredPageMatch;

    annotations.push({
      id: `ref-${entry.key}`,
      kind: "reference",
      page,
      title: buildTitle(entry),
      body,
      quote: `Citada en: ${sectionTitle}.`,
      citekey: entry.key,
      referenceLabel: entry.fields.title || referenceLabel(entry),
      referencePath,
      referencePage: pageMatch.page,
      referencePageConfidence: pageMatch.confidence,
      referencePageReason: pageMatch.reason,
      referencePageSnippet: pageMatch.snippet,
      color: colors[index % colors.length],
      sourceFile: firstOccurrence?.texFile || "docs/thesis/biblio.bib",
      sourceLine: firstOccurrence?.texLine || null
    });
  }

  annotations.sort((a, b) => a.page - b.page || a.citekey.localeCompare(b.citekey));

  const missing = annotations
    .filter((item) => !item.referencePath)
    .map(({ citekey, referenceLabel, page }) => ({ citekey, referenceLabel, page }));

  const content = `// Archivo generado por scripts/generate-reference-annotations.mjs\n` +
    `// No editar a mano: se reconstruye desde docs/thesis/biblio.bib y las citas .tex.\n\n` +
    `export const referenceAnnotations = ${JSON.stringify(annotations, null, 2)};\n\n` +
    `export const missingReferenceAnnotations = ${JSON.stringify(missing, null, 2)};\n\n` +
    `export const referenceAnnotationStats = ${JSON.stringify(
      {
        total: annotations.length,
        withPdf: annotations.filter((item) => item.referencePath).length,
        missingPdf: missing.length,
        pagesMatched: annotations.filter((item) => item.referencePath && item.referencePageConfidence > 0)
          .length,
        highConfidencePages: annotations.filter(
          (item) => item.referencePath && item.referencePageConfidence >= 0.45
        ).length,
        generatedAt: new Date().toISOString()
      },
      null,
      2
    )};\n`;

  await writeFile(outputPath, content, "utf8");
  console.log(
    `[generate:refs] ${annotations.length} anotaciones generadas (${annotations.filter((item) => item.referencePath).length} con PDF local, ${missing.length} sin PDF).`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
