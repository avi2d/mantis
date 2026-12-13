import { parse, type ParserOptions } from "@babel/parser";

export type Source = { readonly path: string; readonly text: string };

export type ParsedComment = {
  readonly value: string;
  readonly block: boolean;
  readonly licenseHeader: boolean;
  readonly line: number;
  readonly start: number;
  readonly end: number;
};

const license = /(?:^|\n)[\t *!]*(?:copyright\b|spdx-license-identifier:|all rights reserved\b|licen[cs]ed under\b|permission is hereby granted\b)/i;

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
    return parse(text, { sourceType: "unambiguous", plugins, attachComment: false, allowReturnOutsideFunction: !typescript });
  } catch {
    return undefined;
  }
}

function parseComments(mode: Language, text: string): readonly ParsedComment[] | undefined {
  const ast = parseSource(mode, text);
  if (!ast?.comments) return undefined;
  const comments: ParsedComment[] = [];
  let headerEnd: number | undefined = ast.program.interpreter?.end ?? 0;
  for (const { type, value, loc } of ast.comments) {
    if (!loc) return undefined;
    const start = loc.start.index;
    const end = loc.end.index;
    const header: boolean = headerEnd !== undefined && text.slice(headerEnd, start).trim() === "";
    headerEnd = header ? end : undefined;
    comments.push({
      value, block: type === "CommentBlock", licenseHeader: header && license.test(value),
      line: loc.start.line, start, end,
    });
  }
  return comments;
}

export function createCommentParser() {
  const byMode = new Map<Language, Map<string, readonly ParsedComment[] | null>>();
  return (mode: Language, text: string) => {
    let cache = byMode.get(mode);
    if (!cache) {
      cache = new Map();
      byMode.set(mode, cache);
    }
    const cached = cache.get(text);
    if (cached !== undefined) return cached;
    const comments = parseComments(mode, text) ?? null;
    cache.set(text, comments);
    return comments;
  };
}
