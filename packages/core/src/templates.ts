type Section = { readonly heading: string; readonly prompt: string };
type Template = {
  readonly title: { readonly kind: "fixed" | "free"; readonly text: string };
  readonly lead: string;
  readonly sections?: readonly Section[];
};

const templates = {
  adr: {
    title: { kind: "free", text: "[The decision]" },
    lead: "[State the date of the decision.]",
    sections: [
      { heading: "Status", prompt: "[State whether the decision is proposed, accepted, or superseded.]" },
      { heading: "Context", prompt: "[Say what prompted the decision and what limits the options.]" },
      { heading: "Decision", prompt: "[State the choice and what follows from it.]" },
    ],
  },
  changelog: {
    title: { kind: "fixed", text: "Changelog" },
    lead: "[List releases newest first. Give each release its own heading.]",
  },
  explanation: {
    title: { kind: "free", text: "[The idea you explain]" },
    lead: "[State the question and give the short answer.]",
    sections: [{ heading: "Reasoning", prompt: "[Explain why the answer holds.]" }],
  },
  "how-to": {
    title: { kind: "free", text: "[The task, starting with a verb]" },
    lead: "[Name the result and any prerequisites.]",
    sections: [{ heading: "Steps", prompt: "1. [Give the first action.]" }],
  },
  readme: {
    title: { kind: "free", text: "[Project name]" },
    lead: "[Say what the project does and who uses it.]",
    sections: [{ heading: "Install", prompt: "1. [Give the first installation step.]" }],
  },
  reference: {
    title: { kind: "free", text: "[The thing you describe]" },
    lead: "[Describe what it is. Use sections or tables for its inputs, outputs, and limits.]",
  },
  tutorial: {
    title: { kind: "free", text: "[What the reader builds]" },
    lead: "[Show what the reader will make and what they will learn.]",
    sections: [
      { heading: "Before you begin", prompt: "[List what the reader needs.]" },
      { heading: "Steps", prompt: "1. [Give the first action and the result the reader should see.]" },
    ],
  },
  vision: {
    title: { kind: "fixed", text: "Vision" },
    lead: "[Say what outcome the project serves and who needs it.]",
    sections: [{ heading: "Scope", prompt: "[State what the project owns and what it leaves to others.]" }],
  },
} satisfies Record<string, Template>;

export type TemplateName = keyof typeof templates;

function isTemplate(name: string): name is TemplateName {
  return Object.hasOwn(templates, name);
}

export const templateNames: readonly TemplateName[] = Object.keys(templates).filter(isTemplate);

export function templateOutline(name: TemplateName): Template {
  return templates[name];
}

export function renderTemplate(name: TemplateName): string {
  const { title, lead, sections } = templateOutline(name);
  const blocks = [`# ${title.text}`, lead];
  for (const { heading, prompt } of sections ?? []) blocks.push(`## ${heading}`, prompt);
  return blocks.join("\n\n") + "\n";
}
