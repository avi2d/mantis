import { toJsonSchema } from "@valibot/to-json-schema";
import { config } from "../src/config";
import { renderTemplate, templateNames } from "../src/docs/templates";

const schema = toJsonSchema(config, {
  target: "draft-2020-12",
  typeMode: "output",
  overrideAction({ valibotAction: action, jsonSchema: schema }) {
    if (action.type === "check") {
      if (schema.type === "array") return { ...schema, uniqueItems: true };
      if (schema.format === "date") return schema;
    }
    if (action.type === "regex" && "requirement" in action && action.requirement instanceof RegExp) {
      const pattern = action.requirement;
      if (pattern.flags !== "" && pattern.flags !== "u") return;
      if (schema.pattern === pattern.source) return schema;
      return { ...schema, allOf: [...schema.allOf ?? [], { pattern: pattern.source }] };
    }
    return undefined;
  },
});

await Bun.write("dist/config.schema.json", JSON.stringify(schema, null, 2) + "\n");
for (const name of templateNames) await Bun.write("dist/templates/" + name + ".md", renderTemplate(name));
