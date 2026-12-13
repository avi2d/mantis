import { diffArrays } from "diff";
import type { ParsedComment } from "./source";

type ParsedSource = { readonly text: string; readonly comments: readonly ParsedComment[] };

function splitSource({ text, comments }: ParsedSource) {
  const lines: string[] = [];
  const positions: number[] = [];
  let offset = 0;
  function codeUntil(end: number) {
    for (const line of text.slice(offset, end).split(/\r\n|[\n\r\u2028\u2029]/)) {
      if (line.trim()) lines.push(line);
    }
  }
  for (const comment of comments) {
    codeUntil(comment.start);
    positions.push(lines.length);
    offset = comment.end;
  }
  codeUntil(text.length);
  let next = 0;
  function takeBefore(line: number) {
    const start = next;
    while ((positions[next] ?? Infinity) <= line) next++;
    return comments.slice(start, next);
  }
  return { lines, takeBefore };
}

function same(left: ParsedComment, right: ParsedComment) {
  return left.block === right.block && left.value === right.value && left.licenseHeader === right.licenseHeader;
}

function compareRegions(before: ParsedSource, after: ParsedSource) {
  const left = splitSource(before);
  const right = splitSource(after);
  const removed: ParsedComment[] = [];
  const added: ParsedComment[] = [];
  const matches = new Map<ParsedComment, ParsedComment>();
  let i = 0;
  let j = 0;
  function compare() {
    const oldGroup = left.takeBefore(i);
    const newGroup = right.takeBefore(j);
    if (!oldGroup.length && !newGroup.length) return;
    let index = 0;
    for (const change of diffArrays(oldGroup, newGroup, { comparator: same })) {
      for (const comment of change.value) {
        if (change.added) added.push(comment);
        else {
          const previous = oldGroup[index++];
          if (change.removed) removed.push(comment);
          else if (previous) matches.set(comment, previous);
        }
      }
    }
  }

  for (const change of diffArrays(left.lines, right.lines)) {
    if (change.added) j += change.count;
    else if (change.removed) i += change.count;
    else {
      for (let n = 0; n < change.count; n++) {
        compare();
        i++;
        j++;
      }
    }
  }
  compare();
  return { removed, added, matches };
}

function withStatement(text: string, comment: ParsedComment) {
  if (comment.licenseHeader || comment.statementEnd === undefined) return undefined;
  return text.slice(comment.start, comment.statementEnd).replace(/\r\n?/g, "\n");
}

export function matchComments(before: ParsedSource, after: ParsedSource) {
  const { removed, added, matches } = compareRegions(before, after);
  const moves = new Map<string, ParsedComment[]>();
  for (const comment of removed) {
    const unit = withStatement(before.text, comment);
    if (!unit) continue;
    const copies = moves.get(unit);
    if (copies) copies.push(comment);
    else moves.set(unit, [comment]);
  }
  for (const comment of added) {
    const unit = withStatement(after.text, comment);
    const previous = unit && moves.get(unit)?.pop();
    if (previous) matches.set(comment, previous);
  }
  return matches;
}
