import { Result, Schema, SchemaIssue } from "effect";
import type { Document } from "effect/JsonSchema";
import { CommentSettings } from "./comment-settings";
import { policyFields } from "./policy-settings";
import { type GateName, gateNames, isGateName, profileNames } from "./registry";

const shapeOptions = { onExcessProperty: "error" } as const;

const ConfigSchema = Schema.Struct({
  lint: Schema.optionalKey(Schema.Struct({
    profile: Schema.optionalKey(Schema.Literals(profileNames)),
    gates: Schema.optionalKey(Schema.UniqueArray(Schema.Literals(gateNames.filter(isGateName)))),
  })),
  comments: Schema.optionalKey(CommentSettings),
  ...policyFields,
});

export type Config = typeof ConfigSchema.Type;

const decode = Schema.decodeUnknownResult(ConfigSchema, shapeOptions);
const format = SchemaIssue.makeFormatterStandardSchemaV1();

const settings = {
  "adr-index": "adrIndex",
  advisories: "advisories",
  comments: "comments",
  copy: "copy",
  "css-size": "cssSize",
  docs: "docs",
  repetition: undefined,
  secrets: undefined,
  suppressions: undefined,
} as const satisfies Record<GateName, Exclude<keyof Config, "lint"> | undefined>;

function selectedSettings(value: unknown, gate: GateName): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const key = settings[gate];
  return Object.fromEntries(Object.entries(value).filter(([field]) => field === key));
}

export function decodeConfig(source: string, gate?: GateName): Config {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("mantis.core.json is not valid JSON.");
  }
  const result = decode(gate === undefined ? value : selectedSettings(value, gate));
  if (Result.isFailure(result)) {
    const path = format(result.failure.issue).issues[0]?.path;
    const where = path?.length ? ` at ${JSON.stringify(path.map(String).join("."))}` : "";
    throw new Error(`mantis.core.json has an invalid value${where}. See the Core config schema.`);
  }
  return result.success;
}

export function editorSchema(): Document<"draft-2020-12">["schema"] {
  const { schema, definitions } = Schema.toJsonSchemaDocument(ConfigSchema, shapeOptions);
  return { $schema: "https://json-schema.org/draft/2020-12/schema", ...schema, $defs: definitions };
}
