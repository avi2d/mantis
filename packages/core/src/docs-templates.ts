import type { Root } from "mdast";
import type { Policies } from "./policy-settings";
import type { Finding } from "./gate-result";
import { headingText } from "./markdown";
import { settingsChanged } from "./settings-change";
import type { Snapshot } from "./snapshot";
import { templateOutline, type TemplateName } from "./templates";

function outlineFindings(document: Root, path: string, template: TemplateName): readonly Finding[] {
  const { title, sections } = templateOutline(template);
  const headings = document.children.filter((node) => node.type === "heading");
  const titles = headings.filter(({ depth }) => depth === 1);
  const findings: Finding[] = [];
  const add = (fix: string, line = 1) => { findings.push({ path, line, rule: "template-outline", fix }); };
  const actualTitle = titles[0];
  if (titles.length !== 1 || !headingText(actualTitle).trim()) {
    add(`Use one level-one title for the ${template} template.`);
  } else if (title.kind === "fixed" && headingText(actualTitle) !== title.text) {
    add(`Use ${JSON.stringify(title.text)} as the title for the ${template} template.`, actualTitle.position?.start.line);
  }
  const subsections = headings.filter(({ depth }) => depth === 2).map(headingText);
  let last = -1;
  for (const { heading } of sections ?? []) {
    const first = subsections.indexOf(heading);
    if (first === -1) add(`Add the ${JSON.stringify(heading)} section required by the ${template} template.`);
    else if (first <= last) add(`Place the ${JSON.stringify(heading)} section in ${template} template order.`);
    else last = first;
  }
  return findings;
}

export function checkTemplates(snapshot: Snapshot, policy: Policies["docs"], documents: ReadonlyMap<string, Root>): readonly Finding[] {
  if (!policy?.templates?.length) return [];
  const recheck = settingsChanged(snapshot, "docs", policy);
  const findings: Finding[] = [];
  for (const { path, template } of policy.templates) {
    const document = documents.get(path);
    if (!document) throw new Error(`docs.templates must name a tracked Markdown file: ${JSON.stringify(path)}.`);
    if (recheck || (snapshot.scope.kind === "change" && snapshot.scope.previous.has(path))) {
      findings.push(...outlineFindings(document, path, template));
    }
  }
  return findings;
}
