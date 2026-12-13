import type { ParsedComment } from "./source";

export const suppression = /(?:@ts-(?:expect-error|ignore|nocheck)\b|\b(?:eslint|oxlint|stylelint)-disable(?:-next-line|-line)?\b|\b(?:biome|prettier)-ignore\b|\bjscpd:ignore\b)/;

export function suppressionTargets(text: string, comments: readonly ParsedComment[]) {
  const targets = new Map<ParsedComment, string>();
  let lines: string[] | undefined;
  let nextCode: string[] | undefined;
  for (const comment of comments) {
    const directive = suppression.exec(comment.value)?.[0];
    if (!directive) continue;
    lines ??= text.split(/\r\n|[\n\r\u2028\u2029]/);
    const after = comment.endLine;
    if (directive.endsWith("-disable-line")) {
      targets.set(comment, lines[after - 1]?.trim() ?? "");
    } else if (directive.endsWith("-disable-next-line")) {
      targets.set(comment, lines[after]?.trim() ?? "");
    } else if (directive === "@ts-ignore" || directive === "@ts-expect-error" ||
        directive === "prettier-ignore" || directive === "biome-ignore") {
      nextCode ??= followingCode(lines);
      targets.set(comment, nextCode[after] ?? "");
    }
  }
  return targets;
}

function followingCode(lines: readonly string[]) {
  const targets: string[] = [];
  let next = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]?.trim();
    if (line && !line.startsWith("//")) next = line;
    targets[i] = next;
  }
  return targets;
}
