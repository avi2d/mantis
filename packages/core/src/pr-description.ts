import { createHash } from "node:crypto";
import type { CommandResult } from "@avi2dg/mantis-shared";
import { Schema } from "effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import { headingText } from "./markdown";

const requiredHeadings = [
  "Why",
  "What changed",
  "Before and After",
  "How it was checked",
  "What is out of scope or left",
] as const;

const decodeEvent = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({
  pull_request: Schema.Struct({ body: Schema.NullOr(Schema.String) }),
})));

async function readDescription(bodyPath: string | undefined, eventPath: string | undefined): Promise<string> {
  if (bodyPath !== undefined) return Bun.file(bodyPath).text();
  if (!eventPath) throw new Error("Pass a Markdown file or set GITHUB_EVENT_PATH to a pull_request event.");
  const event = await Bun.file(eventPath).text();
  try {
    return decodeEvent(event).pull_request.body ?? "";
  } catch {
    throw new Error("GITHUB_EVENT_PATH must contain a pull_request event with a string or null body.");
  }
}

function topLevelHeadings(body: string): string[] {
  return fromMarkdown(body).children.flatMap((node) =>
    node.type === "heading" && node.depth === 2 ? [headingText(node)] : []);
}

function headingFindings(body: string): string[] {
  const headings = topLevelHeadings(body);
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

const decodeAttestation = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({
  head_sha: Schema.String.check(Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u)),
})));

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
  try {
    if (attestations.length !== 1 || (close >= 0 && attestations[0].index >= close)) throw new Error();
    decodeAttestation(attestations[0][1]);
  } catch {
    findings.push("Validation record must contain one head-bound attestation");
  }
  return findings;
}

function htmlMatches(body: string, pattern: RegExp): { text: string; index: number }[] {
  return fromMarkdown(body).children.flatMap((node) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type !== "html" || start === undefined || end === undefined) return [];
    return [...body.slice(start, end).matchAll(pattern)].map((match) => ({ text: match[0], index: start + match.index }));
  });
}

function descriptionFindings(body: string): string[] {
  const markers = htmlMatches(body, /<!--\s*\/?\s*no-mistakes-pr-appendix\b[^\n]*-->/gi);
  const validationCount = htmlMatches(body, /<summary>\s*Validation\s*<\/summary>/gi).length;
  if (markers.length === 0 && validationCount === 0) return headingFindings(body);
  if (markers.length !== 2) return [...headingFindings(body), "expected exactly one owned Validation record"];

  const [start, end] = markers;
  const opener = /^<!-- no-mistakes-pr-appendix:v1 sha256=([a-f0-9]{64}) -->$/.exec(start.text);
  if (!opener || end.text !== "<!-- /no-mistakes-pr-appendix:v1 -->" || start.index >= end.index) {
    return [...headingFindings(body), "malformed Validation ownership markers"];
  }
  const before = body.slice(0, start.index);
  const content = body.slice(start.index + start.text.length, end.index);
  const after = body.slice(end.index + end.text.length);
  const findings = headingFindings(before + after);
  const afterHeadings = topLevelHeadings(after);
  if (requiredHeadings.some((heading) => afterHeadings.includes(heading))) findings.push("Validation record must follow all author headings");

  return [...findings, ...validationFindings(content, opener[1], validationCount)];
}

export async function checkPrDescription(bodyPath: string | undefined, eventPath: string | undefined): Promise<CommandResult> {
  const findings = descriptionFindings((await readDescription(bodyPath, eventPath)).replaceAll("\r\n", "\n"));
  if (findings.length === 0) return { kind: "skipped", report: "mantis: pr-description: all required headings are in order." };
  return {
    kind: "finding",
    report: findings.map((finding) => `mantis: pr-description: ${finding}`).join("\n"),
  };
}
