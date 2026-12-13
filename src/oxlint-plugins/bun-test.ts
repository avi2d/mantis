import type { CreateRule, ESTree, Plugin, SourceCode } from "@oxlint/plugins";
import { binding, enclosingFunction, importBinding, isFunction, propertyName, type FunctionNode, type Node } from "./ast.js";

type ScopeSource = Pick<SourceCode, "getScope">;
type Invocation = ESTree.CallExpression | ESTree.NewExpression;
const testMethods = new Set(["only", "concurrent", "serial", "failing"]);
const curriedTests = new Set(["each", "if", "skipIf", "todoIf", "failingIf", "concurrentIf", "serialIf"]);

function bunExport(source: ScopeSource, node: Node) {
  const imported = importBinding(source, node);
  if (imported?.source === "bun:test" && imported.kind === "named") return imported.name;
  if (node.type !== "MemberExpression") return undefined;
  const namespace = importBinding(source, node.object);
  return namespace?.source === "bun:test" && namespace.kind === "namespace" ? propertyName(node.property, node.computed) : undefined;
}

function testCallee(source: ScopeSource, callee: Node): boolean {
  const imported = bunExport(source, callee);
  if (imported === "test" || imported === "it") return true;
  if (callee.type === "MemberExpression") return testMethod(source, callee, testMethods);
  return callee.type === "CallExpression" && testMethod(source, callee.callee, curriedTests);
}

function testMethod(source: ScopeSource, callee: Node, methods: ReadonlySet<string>) {
  if (callee.type !== "MemberExpression") return false;
  const method = propertyName(callee.property, callee.computed);
  return method !== undefined && methods.has(method) && testCallee(source, callee.object);
}

function localFunction(source: ScopeSource, node: Node | null | undefined): FunctionNode | undefined {
  if (isFunction(node)) return node;
  if (node?.type !== "Identifier") return undefined;
  const variable = binding(source, node);
  if (variable?.defs.length !== 1 || variable.references.some((reference) => reference.isWrite() && !reference.init)) return undefined;
  const declaration = variable.defs.at(0)?.node;
  if (isFunction(declaration)) return declaration;
  if (declaration?.type === "VariableDeclarator" && declaration.id.type === "Identifier" && isFunction(declaration.init)) return declaration.init;
  return undefined;
}

function isAssertion(source: ScopeSource, { callee }: ESTree.CallExpression) {
  if (callee.type !== "MemberExpression") return false;
  if (propertyName(callee.property, callee.computed) === "unreachable" && bunExport(source, callee.object) === "expect") return true;
  let receiver = callee.object;
  while (receiver.type === "MemberExpression") receiver = receiver.object;
  return receiver.type === "CallExpression" && bunExport(source, receiver.callee) === "expect";
}

function hasAssertion(source: ScopeSource, calls: ReadonlyMap<FunctionNode, readonly Invocation[]>, root: FunctionNode) {
  const reachable = new Set([root]);
  for (const fn of reachable) {
    for (const call of calls.get(fn) ?? []) {
      if (call.type === "CallExpression" && isAssertion(source, call)) return true;
      for (const target of [call.callee, ...call.arguments]) {
        const next = localFunction(source, target);
        if (next !== undefined) reachable.add(next);
      }
    }
  }
  return false;
}

const requireAssertion: CreateRule = {
  create(context) {
    const source = context.sourceCode;
    const calls = new Map<FunctionNode, Invocation[]>();
    const tests: ESTree.CallExpression[] = [];
    const record = (node: Invocation) => {
      const fn = enclosingFunction(node);
      if (fn === undefined) return;
      const found = calls.get(fn);
      if (found === undefined) calls.set(fn, [node]);
      else found.push(node);
    };
    return {
      CallExpression(node) {
        if (testCallee(source, node.callee)) tests.push(node);
        record(node);
      },
      NewExpression: record,
      "Program:exit"() {
        for (const test of tests) {
          const callbacks = test.arguments.slice(1, 3).flatMap((arg) =>
            arg.type === "CallExpression" || arg.type === "NewExpression" ? arg.arguments : [arg]);
          const asserted = callbacks.some((node) => {
            const fn = localFunction(source, node);
            return fn !== undefined && hasAssertion(source, calls, fn);
          });
          if (!asserted) context.report({ node: test.callee, message: "Add a Bun expect matcher to this test or a helper it calls." });
        }
      },
    };
  },
};

export default { meta: { name: "bun-test" }, rules: { "require-assertion": requireAssertion } } satisfies Plugin;
