import { createHash } from "node:crypto";
import * as v from "valibot";
import { verdict, type Finding } from "../result";
import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { headingText } from "./markdown";

const requiredHeadings = [
  "Why",
  "What changed",
  "Before and After",
  "How it was checked",
  "What is out of scope or left",
] as const;

function topLevelHeadings(root: Root): string[] {
  return root.children.flatMap((node) =>
    node.type === "heading" && node.depth === 2 ? [headingText(node)] : []);
}

function headingFindings(headings: readonly string[]): string[] {
  const positions = requiredHeadings.map((heading) => ({
    heading,
    first: headings.indexOf(heading),
    last: headings.lastIndexOf(heading),
  }));

  return positions.flatMap(({ heading, first, last }, index) => {
    if (first < 0) return [`missing heading "${heading}"`];
    const findings = [];
    if (first !== last) findings.push(`duplicate heading "${heading}"`);
    const outOfOrder = positions.slice(0, index).some((earlier) => earlier.last > first)
      || positions.slice(index + 1).some((later) => later.first >= 0 && later.first < last);
    if (outOfOrder) findings.push(`out-of-order heading "${heading}"`);
    return findings;
  });
}

const attestation = v.pipe(v.string(), v.parseJson(), v.object({
  head_sha: v.pipe(v.string(), v.regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u)),
}));

function validationClose(appendix: string): number {
  const details = [...appendix.matchAll(/<\/?details(?:\s[^>]*)?>/gi)];
  let depth = 0;
  for (const tag of details) {
    depth += tag[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return tag.index + tag[0].length;
    if (depth < 0) break;
  }
  return -1;
}

function validationFindings(content: string, expectedDigest: string, validationCount: number): string[] {
  const findings: string[] = [];
  const appendix = content.startsWith("\n") && content.endsWith("\n") ? content.slice(1, -1) : "";
  const digest = createHash("sha256").update(appendix).digest("hex");
  if (!appendix || digest !== expectedDigest) findings.push("Validation record was edited or malformed");

  const wrapped = appendix.startsWith("<details>\n<summary>Validation</summary>\n");
  const close = wrapped ? validationClose(appendix) : appendix.length;
  if (validationCount !== (wrapped ? 1 : 0) || close < 0 || /\S/.test(appendix.slice(close))) {
    findings.push("expected one closed Validation record");
  }
  const attestations = [...appendix.matchAll(/<!-- no-mistakes-pipeline-attestation:v1 (\{[^\n]*\}) -->/g)];
  const [record, extra] = attestations;
  if (!record?.[1] || extra || (close >= 0 && record.index >= close) || !v.safeParse(attestation, record[1]).success) {
    findings.push("Validation record must contain one head-bound attestation");
  }
  return findings;
}

function htmlMatches(root: Root, body: string, pattern: RegExp) {
  return root.children.flatMap((node) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type !== "html" || start === undefined || end === undefined) return [];
    return [...body.slice(start, end).matchAll(pattern)].map((match) => ({ text: match[0], index: start + match.index }));
  });
}

function validation(problem: string): Finding {
  return { rule: "validation-record", problem, fix: "Restore the generated Validation record after the author headings." };
}

function author(root: Root): Finding[] {
  return headingFindings(topLevelHeadings(root)).map(problem => ({
    rule: "author-heading", problem, fix: "Use these level-two headings once, in order: " + requiredHeadings.join(", ") + ".",
  }));
}

export function checkDescription(source: string) {
  return verdict("pr-description", descriptionFindings(source.replaceAll("\r\n", "\n")));
}

function descriptionFindings(body: string): Finding[] {
  const root = fromMarkdown(body);
  const markers = htmlMatches(root, body, /<!--\s*\/?\s*no-mistakes-pr-appendix\b[^\n]*-->/gi);
  const validationCount = htmlMatches(root, body, /<summary>\s*Validation\s*<\/summary>/gi).length;
  if (markers.length === 0 && validationCount === 0) return author(root);
  const [start, end] = markers;
  if (!start || !end || markers.length !== 2) return [...author(root), validation("expected exactly one owned Validation record")];

  const opener = /^<!-- no-mistakes-pr-appendix:v1 sha256=([a-f0-9]{64}) -->$/.exec(start.text);
  if (!opener?.[1] || end.text !== "<!-- /no-mistakes-pr-appendix:v1 -->" || start.index >= end.index) {
    return [...author(root), validation("malformed Validation ownership markers")];
  }
  const before = body.slice(0, start.index);
  const content = body.slice(start.index + start.text.length, end.index);
  const after = body.slice(end.index + end.text.length);
  const findings = author(fromMarkdown(before + after));
  const afterHeadings = topLevelHeadings(fromMarkdown(after));
  if (requiredHeadings.some((heading) => afterHeadings.includes(heading))) findings.push(validation("Validation record must follow all author headings"));

  return [...findings, ...validationFindings(content, opener[1], validationCount).map(validation)];
}
