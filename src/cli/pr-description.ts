import * as v from "valibot";
import type { Run } from "../result";
import { checkDescription } from "../text/pr-description";

const event = v.object({ pull_request: v.object({ body: v.nullable(v.string()) }) });

export async function checkPrDescription(bodyPath: string | undefined, eventPath: string | undefined): Promise<Run> {
  const check = "pr-description";
  const path = bodyPath ?? eventPath;
  if (!path) return [{ check, status: "refused", reason: "Pass a Markdown file or set GITHUB_EVENT_PATH to a pull_request event." }];
  let source: string;
  try {
    source = await Bun.file(path).text();
  } catch {
    return [{ check, status: "refused", reason: "Cannot read " + path + "." }];
  }
  if (bodyPath !== undefined) return [checkDescription(source)];
  const decoded = v.safeParse(v.pipe(v.string(), v.parseJson(), event), source);
  if (!decoded.success) {
    return [{ check, status: "refused", reason: "GITHUB_EVENT_PATH must contain a pull_request event with a string or null body." }];
  }
  return [checkDescription(decoded.output.pull_request.body ?? "")];
}
