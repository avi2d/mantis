import type { RootContent } from "mdast";
import { budgetInputs } from "./budget-inputs";
import type { Policies } from "./policy-settings";
import type { Finding, GateResult } from "./gate-result";
import { excludedElements, htmlText, type TextPart } from "./html";
import { markdownFile, markdownNodes, parseMarkdown } from "./markdown";
import { settingsChanged } from "./settings-change";
import type { Snapshot } from "./snapshot";

const sentences = new Intl.Segmenter("und", { granularity: "sentence" });
const word = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;
const inlineTag = /^<(\/?)([a-z][a-z\d-]*)[\s/>]/i;

function excludedTagDepth(depth: number, html: string): number {
  const tag = inlineTag.exec(html);
  if (!tag || !excludedElements.has(tag[2].toLowerCase())) return depth;
  return tag[1] ? Math.max(0, depth - 1) : depth + 1;
}

function inlineParts(block: RootContent): TextPart[] {
  const parts: TextPart[] = [];
  let hidden = 0;
  for (const child of markdownNodes(block)) {
    const line = child.position?.start.line ?? 1;
    if (child.type === "html") {
      const depth = excludedTagDepth(hidden, child.value);
      if (depth > hidden) parts.push({ text: " ", line });
      hidden = depth;
    }
    if (hidden > 0) continue;
    if (child.type === "text") parts.push({ text: child.value, line });
    if (child.type === "break" || child.type === "inlineCode") parts.push({ text: " ", line });
  }
  return parts;
}

function* markdownText(source: string): Generator<readonly TextPart[]> {
  for (const node of markdownNodes(parseMarkdown(source))) {
    if (node.type === "html") yield* htmlText(node.value, node.position?.start.line ?? 1);
    if (node.type === "paragraph" || node.type === "heading" || node.type === "tableCell") yield inlineParts(node);
  }
}

function sentenceLine(parts: readonly TextPart[], start: number): number {
  let offset = start;
  for (const { text, line } of parts) {
    if (offset < text.length) return line + (text.slice(0, offset).match(/\n/g)?.length ?? 0);
    offset -= text.length;
  }
  return parts.at(-1)?.line ?? 1;
}

function longSentences(parts: readonly TextPart[], path: string, limit: number): Finding[] {
  const text = parts.map((part) => part.text).join("").replace(/[\r\n]/g, " ");
  const findings: Finding[] = [];
  for (const { segment, index } of sentences.segment(text)) {
    const firstWord = segment.search(word);
    if (firstWord < 0) continue;
    const count = [...segment.matchAll(word)].length;
    if (count > limit) findings.push({
      path,
      line: sentenceLine(parts, index + firstWord),
      rule: "sentence-length",
      fix: `Split the ${count}-word sentence to fit the ${limit}-word limit.`,
    });
  }
  return findings;
}

export function checkCopy(snapshot: Snapshot, config: Pick<Policies, "copy">): GateResult {
  const policy = config.copy;
  if (!policy) throw new Error("Declare copy.inputs and copy.maxSentenceWords in mantis.core.json.");
  const inputs = budgetInputs(snapshot, {
    key: "copy.inputs",
    globs: policy.inputs,
    description: "HTML or Markdown",
    supports: (path) => markdownFile(path) || /\.html?$/i.test(path),
  }, settingsChanged(snapshot, "copy", policy));
  if (inputs.size === 0) return { kind: "skip", detail: "skipped; no change to selected HTML or Markdown files" };
  const findings: Finding[] = [];
  for (const [path, source] of inputs) {
    const blocks = markdownFile(path) ? markdownText(source) : htmlText(source);
    for (const parts of blocks) findings.push(...longSentences(parts, path, policy.maxSentenceWords));
  }
  if (findings.length > 0) return { kind: "finding", findings };
  return { kind: "pass", detail: `checked ${inputs.size} ${inputs.size === 1 ? "file" : "files"}; no findings` };
}
