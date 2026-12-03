import type { ESTree, Scope, SourceCode, Variable } from "@oxlint/plugins";

export type Node = ESTree.Node;
export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

export function isFunction(node: Node | null | undefined): node is FunctionNode {
  return node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression" || node?.type === "FunctionDeclaration";
}

export function enclosingFunction(node: Node): FunctionNode | undefined {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (isFunction(parent)) return parent;
  }
  return undefined;
}

export function propertyName(property: Node, computed: boolean): string | undefined {
  if (property.type === "Identifier" && !computed) return property.name;
  if (property.type === "Literal" && typeof property.value === "string") return property.value;
  return undefined;
}

export function binding(source: Pick<SourceCode, "getScope">, node: Node): Variable | undefined {
  if (node.type !== "Identifier") return undefined;
  for (let scope: Scope | null = source.getScope(node); scope !== null; scope = scope.upper) {
    const variable = scope.set.get(node.name);
    if (variable !== undefined) return variable;
  }
  return undefined;
}

type ImportBinding = { source: string; kind: "named"; name: string } | { source: string; kind: "namespace" };

export function importBinding(source: Pick<SourceCode, "getScope">, node: Node): ImportBinding | undefined {
  const definition = binding(source, node)?.defs[0];
  if (definition?.type !== "ImportBinding" || definition.parent?.type !== "ImportDeclaration" ||
    definition.parent.importKind === "type") return undefined;
  const specifier = definition.node;
  if (specifier.type === "ImportSpecifier" && specifier.importKind !== "type") {
    const name = propertyName(specifier.imported, false);
    if (name !== undefined) return { source: definition.parent.source.value, kind: "named", name };
  }
  if (specifier.type === "ImportNamespaceSpecifier") return { source: definition.parent.source.value, kind: "namespace" };
  return undefined;
}
