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

function headingFindings(body: string): string[] {
  const headings = fromMarkdown(body).children.flatMap((node) =>
    node.type === "heading" && node.depth === 2 ? [headingText(node)] : []);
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

export async function checkPrDescription(bodyPath: string | undefined, eventPath: string | undefined): Promise<CommandResult> {
  const findings = headingFindings(await readDescription(bodyPath, eventPath));
  if (findings.length === 0) return { kind: "skipped", report: "mantis: pr-description: all required headings are in order." };
  return {
    kind: "finding",
    report: findings.map((finding) => `mantis: pr-description: ${finding}`).join("\n"),
  };
}
