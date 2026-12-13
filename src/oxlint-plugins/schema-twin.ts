import type { CreateRule, ESTree, SourceCode } from "@oxlint/plugins";
import { importBinding, propertyName, type Node } from "./ast.js";

type Primitive = "string" | "number" | "boolean" | "bigint";
type Value = { kind: "primitive"; name: Primitive } | { kind: "literal"; value: string | number | boolean | bigint };
type Field = { name: string; value: Value; optional: boolean };
type ScopeSource = Pick<SourceCode, "getScope">;

function literal(node: Node): Value | undefined {
  if (node.type !== "Literal") return undefined;
  const { value } = node;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return { kind: "literal", value };
  }
  return undefined;
}

function annotation(type: ESTree.TSType): Value | undefined {
  if (type.type === "TSStringKeyword") return { kind: "primitive", name: "string" };
  if (type.type === "TSNumberKeyword") return { kind: "primitive", name: "number" };
  if (type.type === "TSBooleanKeyword") return { kind: "primitive", name: "boolean" };
  if (type.type === "TSBigIntKeyword") return { kind: "primitive", name: "bigint" };
  return type.type === "TSLiteralType" ? literal(type.literal) : undefined;
}

function shapeFields(members: readonly ESTree.TSSignature[]): Field[] | undefined {
  const result: Field[] = [];
  for (const member of members) {
    if (member.type !== "TSPropertySignature" || member.typeAnnotation == null) return undefined;
    const name = propertyName(member.key, member.computed);
    const value = annotation(member.typeAnnotation.typeAnnotation);
    if (name === undefined || value === undefined) return undefined;
    result.push({ name, value, optional: member.optional });
  }
  return result.length >= 2 ? result : undefined;
}

function schemaMember(source: ScopeSource, node: Node) {
  if (node.type !== "MemberExpression") return undefined;
  const imported = importBinding(source, node.object);
  if ((imported?.source === "effect" && imported.kind === "named" && imported.name === "Schema") ||
    (imported?.source === "effect/Schema" && imported.kind === "namespace")) return propertyName(node.property, node.computed);
  return undefined;
}

function schemaValue(source: ScopeSource, node: Node, optional = false): Omit<Field, "name"> | undefined {
  if (node.type === "CallExpression") {
    const name = schemaMember(source, node.callee);
    const arg = node.arguments.at(0);
    if (arg === undefined) return undefined;
    if (name === "optional" || name === "optionalKey") return schemaValue(source, arg, true);
    if (name !== "Literal") return undefined;
    const value = literal(arg);
    return value === undefined ? undefined : { value, optional };
  }
  const name = schemaMember(source, node);
  if (name === undefined) return undefined;
  switch (name) {
    case "String":
    case "NonEmptyString":
    case "Trimmed": return { value: { kind: "primitive", name: "string" }, optional };
    case "Number":
    case "Int":
    case "Finite": return { value: { kind: "primitive", name: "number" }, optional };
    case "Boolean": return { value: { kind: "primitive", name: "boolean" }, optional };
    case "BigInt": return { value: { kind: "primitive", name: "bigint" }, optional };
    default: return undefined;
  }
}

function schemaProperties(source: ScopeSource, { properties }: ESTree.ObjectExpression): Field[] | undefined {
  const fields: Field[] = [];
  for (const property of properties) {
    if (property.type !== "Property") return undefined;
    const key = propertyName(property.key, property.computed);
    const field = schemaValue(source, property.value);
    if (key === undefined || field === undefined) return undefined;
    fields.push({ name: key, ...field });
  }
  return fields;
}

function schemaFields(source: ScopeSource, { callee, arguments: args }: ESTree.CallExpression): Field[] | undefined {
  const name = schemaMember(source, callee.type === "CallExpression" ? callee.callee : callee);
  if (name !== "Struct" && name !== "TaggedStruct" && name !== "Class" && name !== "TaggedError") return undefined;
  const object = args.find((arg) => arg.type === "ObjectExpression");
  const fields = object === undefined ? undefined : schemaProperties(source, object);
  if (fields === undefined) return undefined;
  if (name === "TaggedStruct" || name === "TaggedError") {
    const tag = args.at(0);
    if (tag?.type !== "Literal" || typeof tag.value !== "string") return undefined;
    fields.push({ name: "_tag", value: { kind: "literal", value: tag.value }, optional: false });
  }
  return fields.length >= 2 ? fields : undefined;
}

function sameValue(a: Value, b: Value) {
  return a.kind === "primitive" ? b.kind === "primitive" && a.name === b.name : b.kind === "literal" && a.value === b.value;
}

function sameFields(left: readonly Field[], right: readonly Field[]) {
  if (left.length !== right.length) return false;
  const byName = new Map(right.map((field) => [field.name, field]));
  if (byName.size !== right.length || new Set(left.map(({ name }) => name)).size !== left.length) return false;
  return left.every((field) => {
    const other = byName.get(field.name);
    return other !== undefined && field.optional === other.optional && sameValue(field.value, other.value);
  });
}

export const schemaTwin: CreateRule = {
  create(context) {
    const shapes: Array<{ node: Node; fields: readonly Field[] }> = [];
    const schemas: Field[][] = [];
    return {
      TSInterfaceBody(node) {
        if (node.parent.type !== "TSInterfaceDeclaration" || node.parent.extends.length !== 0) return;
        const fields = shapeFields(node.body);
        if (fields !== undefined) shapes.push({ node, fields });
      },
      TSTypeLiteral(node) {
        const fields = shapeFields(node.members);
        if (fields !== undefined) shapes.push({ node, fields });
      },
      CallExpression(node) {
        const fields = schemaFields(context.sourceCode, node);
        if (fields !== undefined) schemas.push(fields);
      },
      "Program:exit"() {
        for (const { node, fields } of shapes) {
          if (schemas.some((schema) => sameFields(fields, schema))) {
            context.report({ node, message: "This type repeats a Schema in the same file. Derive the type from the Schema instead." });
          }
        }
      },
    };
  },
};
