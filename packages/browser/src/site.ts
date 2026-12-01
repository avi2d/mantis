import { constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";

export type Route = { readonly path: string; readonly file: string };

export type BuiltSite = {
  readonly directory: string;
  readonly pages: ReadonlyMap<string, string>;
};

type Site = { readonly kind: "built"; readonly site: BuiltSite }
  | { readonly kind: "missing"; readonly entries: readonly string[] };

function isMissing(error: unknown) {
  return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
}

async function siteFile(directory: string, path: string) {
  try {
    const file = await realpath(join(directory, path));
    if (!file.startsWith(directory.endsWith(sep) ? directory : directory + sep)) return undefined;
    if (!(await stat(file)).isFile()) return undefined;
    await access(file, constants.R_OK);
    return file;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

export async function readSite(site: string, routes: readonly Route[]): Promise<Site> {
  let directory: string;
  try {
    directory = await realpath(site);
    if (!(await stat(directory)).isDirectory()) throw new Error("build the site before checking");
  } catch (error) {
    if (isMissing(error)) throw new Error("build the site before checking", { cause: error });
    throw error;
  }

  const pages = new Map<string, string>();
  const missing: string[] = [];
  for (const route of routes) {
    const entry = `${JSON.stringify(route.path)} (file ${JSON.stringify(route.file)})`;
    try {
      const file = await siteFile(directory, route.file);
      if (file === undefined) missing.push(entry);
      else pages.set(routePathname(route.path), file);
    } catch (error) {
      throw new Error(`cannot read the built file for route ${entry}`, { cause: error });
    }
  }
  return missing.length > 0 ? { kind: "missing", entries: missing } : { kind: "built", site: { directory, pages } };
}

export function routePathname(path: string): string {
  return new URL(path, "http://localhost").pathname;
}

function decodePath(pathname: string) {
  try {
    const path = decodeURIComponent(pathname);
    return path.includes("\0") ? undefined : path;
  } catch {
    return undefined;
  }
}

export function serveSite({ directory, pages }: BuiltSite): Bun.Server<undefined> {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const page = pages.get(pathname);
      if (page !== undefined) {
        return new Response(Bun.file(page), { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      const path = decodePath(pathname);
      const asset = path === undefined ? undefined : await siteFile(directory, path);
      return asset === undefined ? new Response(null, { status: 404 }) : new Response(Bun.file(asset));
    },
    error() {
      return new Response(null, { status: 500 });
    },
  });
}
