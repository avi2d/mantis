import { diffArrays } from "diff";
import type { ParsedComment } from "./source";

type Token = string | ParsedComment;

function tokens(text: string, comments: readonly ParsedComment[]) {
  const result: Token[] = [];
  let offset = 0;
  function codeUntil(end: number) {
    for (const line of text.slice(offset, end).split(/\r\n|[\n\r\u2028\u2029]/)) {
      if (line.trim()) result.push(line);
    }
  }
  for (const comment of comments) {
    codeUntil(comment.start);
    result.push(comment);
    offset = comment.end;
  }
  codeUntil(text.length);
  return result;
}

function same(left: Token, right: Token) {
  if (typeof left === "string" || typeof right === "string") return left === right;
  return left.block === right.block && left.value === right.value && left.licenseHeader === right.licenseHeader;
}

type ParsedSource = { readonly text: string; readonly comments: readonly ParsedComment[] };

export function changedComments(before: ParsedSource, after: ParsedSource) {
  const changes = diffArrays(tokens(before.text, before.comments), tokens(after.text, after.comments), { comparator: same });
  const added = new Set<ParsedComment>();
  for (const change of changes) {
    if (!change.added) continue;
    for (const token of change.value) {
      if (typeof token !== "string") added.add(token);
    }
  }
  return added;
}
