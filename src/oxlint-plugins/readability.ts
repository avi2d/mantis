import type { CreateRule, ESTree, Plugin } from "@oxlint/plugins";
import { propertyName } from "./ast.js";

type Node = ESTree.Node;

type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression | ESTree.StaticBlock;

type SelfName = { kind: "identifier" | "member"; name: string };
type SelfNames = { own: string | undefined; bound: SelfName | undefined };

function memberName(key: Node, computed: boolean): SelfName | undefined {
  const name = propertyName(key, computed);
  return name === undefined ? undefined : { kind: "member", name };
}

function boundName(node: ESTree.Function | ESTree.ArrowFunctionExpression): SelfName | undefined {
  const parent = node.parent;
  if (parent.type === "VariableDeclarator" && parent.init === node && parent.id.type === "Identifier") {
    return { kind: "identifier", name: parent.id.name };
  }
  if ((parent.type === "Property" || parent.type === "MethodDefinition" || parent.type === "PropertyDefinition" ||
    parent.type === "AccessorProperty") && parent.value === node) return memberName(parent.key, parent.computed);
  if (parent.type !== "AssignmentExpression" || parent.right !== node) return undefined;
  if (parent.left.type === "Identifier") return { kind: "identifier", name: parent.left.name };
  if (parent.left.type === "MemberExpression" && parent.left.object.type === "ThisExpression") {
    return memberName(parent.left.property, parent.left.computed);
  }
  return undefined;
}

function selfNames(node: FunctionNode): SelfNames {
  if (node.type === "StaticBlock") return { own: undefined, bound: undefined };
  return { own: node.type !== "ArrowFunctionExpression" && node.id !== null ? node.id.name : undefined, bound: boundName(node) };
}

function callsSelf(callee: Node, { own, bound }: SelfNames) {
  if (callee.type === "Identifier") return callee.name === own || (bound?.kind === "identifier" && callee.name === bound.name);
  return bound?.kind === "member" && callee.type === "MemberExpression" && callee.object.type === "ThisExpression" &&
    propertyName(callee.property, callee.computed) === bound.name;
}

function nestedUnder(parent: Node, child: Node): boolean {
  if (parent.type === "IfStatement") {
    return child === parent.consequent || (child === parent.alternate && child.type !== "IfStatement");
  }
  if (parent.type === "ConditionalExpression") return child !== parent.test;
  if (parent.type === "SwitchStatement") return child.type === "SwitchCase";
  if (parent.type === "CatchClause" || parent.type === "ForStatement" || parent.type === "ForInStatement" ||
    parent.type === "ForOfStatement" || parent.type === "WhileStatement" || parent.type === "DoWhileStatement") return child === parent.body;
  return false;
}

function nesting(node: Node, root: FunctionNode) {
  let depth = 0;
  let child = node;
  for (let parent = child.parent; parent && parent !== root; parent = parent.parent) {
    if (nestedUnder(parent, child)) depth++;
    child = parent;
  }
  return depth;
}

function complexityLimit(option: unknown) {
  if (typeof option !== "object" || option === null || !("max" in option) ||
    typeof option.max !== "number" || !Number.isSafeInteger(option.max) || option.max < 1) {
    throw new TypeError("Mantis Oxlint: set readability/cognitive-complexity to [severity, { max: positive integer }].");
  }
  return option.max;
}

const cognitiveComplexity: CreateRule = {
  meta: {
    schema: [{ type: "object", required: ["max"], properties: { max: { type: "integer", minimum: 1 } }, additionalProperties: false }],
  },
  create(context) {
    const limit = complexityLimit(context.options[0]);
    const frames: Array<{ root: FunctionNode; names: SelfNames; score: number; recursive: boolean }> = [];
    const start = (root: FunctionNode) => { frames.push({ root, names: selfNames(root), score: 0, recursive: false }); };
    const end = () => {
      const frame = frames.pop();
      if (frame === undefined) return;
      const score = frame.score + Number(frame.recursive);
      if (score <= limit) return;
      const subject = frame.root.type === "StaticBlock" ? "Static block" : `Function \`${frame.names.own ?? frame.names.bound?.name ?? "anonymous"}\``;
      context.report({ node: frame.root, message: `${subject} has a cognitive complexity of ${score}. Maximum allowed is ${limit}.` });
    };
    const branch = (node: Node) => {
      const frame = frames.at(-1);
      if (frame !== undefined) frame.score += 1 + nesting(node, frame.root);
    };
    const point = () => {
      const frame = frames.at(-1);
      if (frame !== undefined) frame.score++;
    };
    const markRecursion = ({ callee }: ESTree.CallExpression | ESTree.NewExpression) => {
      const frame = frames.at(-1);
      if (frame !== undefined && callsSelf(callee, frame.names)) frame.recursive = true;
    };

    return {
      ArrowFunctionExpression: start,
      "ArrowFunctionExpression:exit": end,
      FunctionDeclaration: start,
      "FunctionDeclaration:exit": end,
      FunctionExpression: start,
      "FunctionExpression:exit": end,
      StaticBlock: start,
      "StaticBlock:exit": end,
      IfStatement(node) {
        if (node.parent.type === "IfStatement" && node.parent.alternate === node) point();
        else branch(node);
        if (node.alternate !== null && node.alternate.type !== "IfStatement") point();
      },
      ConditionalExpression: branch,
      SwitchStatement: branch,
      CatchClause: branch,
      ForStatement: branch,
      ForInStatement: branch,
      ForOfStatement: branch,
      WhileStatement: branch,
      DoWhileStatement: branch,
      LogicalExpression(node) {
        if (node.operator === "??") return;
        if (node.parent.type !== "LogicalExpression" || node.parent.operator !== node.operator) point();
      },
      BreakStatement(node) { if (node.label !== null) point(); },
      ContinueStatement(node) { if (node.label !== null) point(); },
      CallExpression: markRecursion,
      NewExpression: markRecursion,
    };
  },
};

function readsProps(value: Node, names: ReadonlySet<string>): boolean {
  if (value.type === "TSAsExpression" || value.type === "TSSatisfiesExpression" ||
    value.type === "TSNonNullExpression" || value.type === "TSTypeAssertion") return readsProps(value.expression, names);
  if (value.type === "Identifier") return names.has(value.name);
  if (value.type !== "MemberExpression" || (value.computed && value.property.type !== "Literal")) return false;
  return (value.object.type === "Identifier" && value.object.name === "Astro" && !value.computed &&
    value.property.type === "Identifier" && value.property.name === "props") || readsProps(value.object, names);
}

function bindProps(pattern: ESTree.BindingPattern, names: Set<string>): boolean {
  switch (pattern.type) {
    case "Identifier":
      names.add(pattern.name);
      return true;
    case "AssignmentPattern":
      return (pattern.right.type === "Literal" || readsProps(pattern.right, names)) && bindProps(pattern.left, names);
    case "ObjectPattern":
      return pattern.properties.every((property) => property.type === "RestElement"
        ? bindProps(property.argument, names)
        : (!property.computed || property.key.type === "Literal") && bindProps(property.value, names));
    case "ArrayPattern":
      return pattern.elements.every((item) => item === null ||
        bindProps(item.type === "RestElement" ? item.argument : item, names));
  }
}

function bindAstroStatement(statement: ESTree.Program["body"][number], names: Set<string>) {
  if (statement.type === "ImportDeclaration" || statement.type === "EmptyStatement" || statement.type === "ExportAllDeclaration") return true;
  if (statement.type === "ExportNamedDeclaration" && statement.source !== null) return true;
  const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
  if (declaration?.type === "TSInterfaceDeclaration" || declaration?.type === "TSTypeAliasDeclaration") return true;
  return statement.type === "VariableDeclaration" && statement.declarations.every(({ id, init }) =>
    init !== null && readsProps(init, names) && bindProps(id, names));
}

const thinAstro: CreateRule = {
  create(context) {
    if (!context.filename.endsWith(".astro")) return {};
    return {
      Program({ body }) {
        let names = new Set<string>();
        for (const statement of body) {
          const next = new Set(names);
          if (bindAstroStatement(statement, next)) names = next;
          else context.report({ node: statement, message: "Keep imports, types, and prop reads in Astro. Move this logic into a module." });
        }
      },
    };
  },
};

export default {
  meta: { name: "readability" },
  rules: { "cognitive-complexity": cognitiveComplexity, "thin-astro": thinAstro },
} satisfies Plugin;
