import { Result, Schema, SchemaIssue } from "effect";
import type { Document } from "effect/JsonSchema";
import { CommentSettings } from "./comment-settings";
import { AdrIndexSettings, CopySettings, CssSizeSettings, DocsSettings } from "./policy-settings";
import { gateNames, isGateName } from "./registry";

const shapeOptions = { onExcessProperty: "error" } as const;

const ConfigSchema = Schema.Struct({
  lint: Schema.optionalKey(Schema.Struct({
    gates: Schema.optionalKey(Schema.UniqueArray(Schema.Literals(gateNames.filter(isGateName)))),
  })),
  comments: Schema.optionalKey(CommentSettings),
  adrIndex: Schema.optionalKey(AdrIndexSettings),
  copy: Schema.optionalKey(CopySettings),
  cssSize: Schema.optionalKey(CssSizeSettings),
  docs: Schema.optionalKey(DocsSettings),
});

export type Config = typeof ConfigSchema.Type;

const decode = Schema.decodeUnknownResult(ConfigSchema, shapeOptions);
const format = SchemaIssue.makeFormatterStandardSchemaV1();

export function decodeConfig(source: string): Config {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("mantis.core.json is not valid JSON.");
  }
  const result = decode(value);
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
