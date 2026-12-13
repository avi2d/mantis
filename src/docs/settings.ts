import * as v from "valibot";
import { repoPath, section } from "../settings";
import { templateNames } from "./templates";

export const adrIndex = section({ directory: repoPath, index: repoPath });
const assignment = v.strictObject({
  path: repoPath,
  template: v.picklist(templateNames, "Choose a template: " + templateNames.join(", ") + "."),
});
export const docs = section({
  templates: v.exactOptional(v.pipe(
    v.array(assignment),
    v.check(items => new Set(items.map(item => item.path)).size === items.length, "Assign each path only once."),
  )),
});
