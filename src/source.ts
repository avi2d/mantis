import { parse, type ParserOptions } from "@babel/parser";

export type Source = { readonly path: string; readonly text: string };

export type ParsedComment = {
  readonly value: string;
  readonly block: boolean;
  readonly licenseHeader: boolean;
  readonly line: number;
  readonly endLine: number;
  readonly start: number;
  readonly end: number;
  readonly statementEnd: number | undefined;
};

const license = /(?:^|\n)[\t *!]*(?:@preserve[\t ]+)?(?:@license\b|copyright\b|spdx-license-identifier:|all rights reserved\b|licen[cs]ed under\b|permission is hereby granted\b)/i;

export function language(path: string) {
  if (/\.d\.[cm]?ts$/.test(path)) return "declaration";
  if (path.endsWith(".tsx")) return "tsx";
  if (/\.[cm]?ts$/.test(path)) return "typescript";
  if (/\.(?:[cm]?js|jsx)$/.test(path)) return "javascript";
  return undefined;
}

type Language = NonNullable<ReturnType<typeof language>>;

function parseSource(mode: Language, text: string) {
  const typescript = mode !== "javascript";
  const plugins: NonNullable<ParserOptions["plugins"]> = ["decorators-legacy"];
  if (typescript) plugins.push(["typescript", { dts: mode === "declaration" }]);
  if (!typescript || mode === "tsx") plugins.push("jsx");
  try {
    return parse(text, { sourceType: "unambiguous", plugins, allowReturnOutsideFunction: !typescript });
  } catch {
    return undefined;
  }
}

export function parseComments(mode: Language, text: string): readonly ParsedComment[] | undefined {
  const ast = parseSource(mode, text);
  if (!ast?.comments) return undefined;
  const statementEnds = new Map<number, number>();
  for (const statement of ast.program.body) {
    const leading = statement.leadingComments?.at(-1);
    if (!leading?.loc || !statement.loc) continue;
    const { index, column } = leading.loc.start;
    if (!text.slice(index - column, index).trim()) statementEnds.set(index, statement.loc.end.index);
  }
  const comments: ParsedComment[] = [];
  let headerEnd: number | undefined = ast.program.interpreter?.end ?? 0;
  for (const { type, value, loc } of ast.comments) {
    if (!loc) return undefined;
    const body = value.replace(/\r\n?/g, "\n");
    const start = loc.start.index;
    const end = loc.end.index;
    const header: boolean = headerEnd !== undefined && text.slice(headerEnd, start).trim() === "";
    headerEnd = header ? end : undefined;
    comments.push({
      value: body, block: type === "CommentBlock", licenseHeader: header && license.test(body),
      line: loc.start.line, endLine: loc.end.line, start, end, statementEnd: statementEnds.get(start),
    });
  }
  return comments;
}
