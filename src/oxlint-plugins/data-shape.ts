import type { CreateRule, ESTree, Plugin, SourceCode } from "@oxlint/plugins";
import { propertyName, type FunctionNode, type Node } from "./ast.js";
import { schemaTwin } from "./schema-twin.js";

const copyMethods = new Set(["concat", "slice", "toSpliced", "toSorted", "toReversed", "with"]);
const reduceMethods = new Set(["reduce", "reduceRight"]);
const arrayMutators = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"]);
const collectionMutators = new Set(["set", "add", "delete", "clear"]);

type GlobalCheck = Pick<SourceCode, "isGlobalReference">;
type Accumulator = { name: string; array: boolean };

function unwrap(node: Node): Node {
  return node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" || node.type === "TSTypeAssertion" ? unwrap(node.expression) : node;
}

function readsAccumulator(node: Node, name: string) {
  const value = unwrap(node);
  return value.type === "Identifier" && value.name === name;
}

function callsCopy(source: GlobalCheck, node: ESTree.CallExpression, accumulator: Accumulator) {
  if (node.callee.type !== "MemberExpression") return false;
  const { property, computed } = node.callee;
  const object = unwrap(node.callee.object);
  const method = propertyName(property, computed);
  if (method === undefined || object.type !== "Identifier") return false;
  if (accumulator.array && object.name === accumulator.name && copyMethods.has(method)) return true;
  const target = node.arguments.at(0);
  if (object.name === "Object" && method === "assign" && target?.type === "ObjectExpression" && source.isGlobalReference(object)) {
    return node.arguments.slice(1).some((arg) => readsAccumulator(arg, accumulator.name));
  }
  return object.name === "Array" && method === "from" && target !== undefined &&
    source.isGlobalReference(object) && readsAccumulator(target, accumulator.name);
}

function copiesAccumulator(source: GlobalCheck, expression: Node, accumulator: Accumulator): boolean {
  const node = unwrap(expression);
  if (node.type === "ConditionalExpression") {
    return copiesAccumulator(source, node.consequent, accumulator) || copiesAccumulator(source, node.alternate, accumulator);
  }
  if (node.type === "ArrayExpression" || node.type === "ObjectExpression") {
    const items = node.type === "ArrayExpression" ? node.elements : node.properties;
    return items.some((item) => item?.type === "SpreadElement" && readsAccumulator(item.argument, accumulator.name));
  }
  return node.type === "CallExpression" && callsCopy(source, node, accumulator);
}

function copyingReducer(node: ESTree.CallExpression) {
  if (node.callee.type !== "MemberExpression") return undefined;
  const method = propertyName(node.callee.property, node.callee.computed);
  if (method === undefined || !reduceMethods.has(method)) return undefined;
  const first = node.arguments.at(0);
  const second = node.arguments.at(1);
  if (first === undefined || second === undefined) return undefined;
  const callback = unwrap(first);
  const seed = unwrap(second);
  if ((callback.type !== "ArrowFunctionExpression" && callback.type !== "FunctionExpression") ||
    (seed.type !== "ArrayExpression" && seed.type !== "ObjectExpression")) return undefined;
  const param = callback.params.at(0);
  const accumulator = param?.type === "AssignmentPattern" ? param.left : param;
  if (accumulator?.type !== "Identifier") return undefined;
  return { callback, accumulator: { name: accumulator.name, array: seed.type === "ArrayExpression" } };
}

const noReduceAccumulatorCopy: CreateRule = {
  create(context) {
    const reportCopy = (node: ESTree.Expression, accumulator: Accumulator) => {
      if (copiesAccumulator(context.sourceCode, node, accumulator)) {
        context.report({ node, message: "Do not copy the accumulator on each reduce step. Build the collection in place." });
      }
    };
    const reducers = new WeakMap<FunctionNode, Accumulator>();
    return {
      CallExpression(node) {
        const reducer = copyingReducer(node);
        if (reducer === undefined) return;
        const { callback, accumulator } = reducer;
        reducers.set(callback, accumulator);
        if (callback.body !== null && callback.body.type !== "BlockStatement") reportCopy(callback.body, accumulator);
      },
      ReturnStatement(node) {
        if (node.argument === null) return;
        for (let parent: Node | null = node.parent; parent !== null; parent = parent.parent) {
          if (parent.type !== "ArrowFunctionExpression" && parent.type !== "FunctionExpression" && parent.type !== "FunctionDeclaration") continue;
          const accumulator = reducers.get(parent);
          if (accumulator !== undefined) reportCopy(node.argument, accumulator);
          return;
        }
      },
    };
  },
};

const leastShellLines = 5;
const shellLine = /^(?:#!\/(?:usr\/)?bin\/(?:env\s+)?(?:ba|da|z)?sh\b|(?:if|elif|while|until)\s+(?![\s(])|(?:then|fi|do|done|esac)\s*(?:;|$)|(?:trap|exec)\s|case\s.+\sin$)|;\s*(?:then|do)$|;;|(?<![\w$])\$\((?!["'\x60])|"\$@"|\$\{[A-Za-z_]\w*[:#%/}]/u;
const jsLine = /\b(?:const|let|var|function|await|import|export|typeof|new)\s|=>|===|!==|\bconsole\.|[{(]$|^[)}]|(?<!;);$/u;

function stringParts(node: Node | null): string[] {
  if (node === null) return [];
  if (node.type === "Literal" && typeof node.value === "string") return [node.value];
  if (node.type === "TemplateLiteral") return [node.quasis.map(({ value }) => value.cooked ?? value.raw).join("")];
  if (node.type === "ArrayExpression") return node.elements.flatMap(stringParts);
  if (node.type === "BinaryExpression" && node.operator === "+") return [[...stringParts(node.left), ...stringParts(node.right)].join("")];
  return [];
}

const noShellInStrings: CreateRule = {
  create(context) {
    const check = (node: Node) => {
      const parent = node.parent;
      if (parent?.type === "ArrayExpression" || (parent?.type === "BinaryExpression" && parent.operator === "+")) return;
      const lines = stringParts(node).flatMap((part) => part.split("\n")).map((line) => line.trim());
      if (lines.filter((line) => shellLine.test(line) && !jsLine.test(line)).length >= leastShellLines) {
        context.report({ node, message: "Move this shell program to a .sh file so a shell linter can check it." });
      }
    };
    return { Literal: check, TemplateLiteral: check, ArrayExpression: check, BinaryExpression: check };
  },
};

function mutableCollection(type: ESTree.TSType | undefined): ReadonlySet<string> | undefined {
  if (type?.type === "TSArrayType") return arrayMutators;
  if (type?.type !== "TSTypeReference" || type.typeName.type !== "Identifier") return undefined;
  if (type.typeName.name === "Array") return arrayMutators;
  if (type.typeName.name === "Map" || type.typeName.name === "Set") return collectionMutators;
  return undefined;
}

function canMutate(node: Node, mutators: ReadonlySet<string>) {
  const access = node.parent;
  if (access?.type !== "MemberExpression" || access.object !== node) {
    return access?.type !== "BinaryExpression" && access?.type !== "UnaryExpression";
  }
  return canMutateMember(access, access.parent, mutators);
}

function canMutateMember(access: ESTree.MemberExpression, operation: Node | null, mutators: ReadonlySet<string>) {
  if (operation?.type === "AssignmentExpression" && operation.left === access) return true;
  if (operation?.type === "UpdateExpression" || (operation?.type === "UnaryExpression" && operation.operator === "delete")) return true;
  if (operation?.type !== "CallExpression" || operation.callee !== access) return false;
  const method = propertyName(access.property, access.computed);
  return method === undefined || mutators.has(method);
}

const readonlyCollectionParam: CreateRule = {
  create(context) {
    const check = (fn: FunctionNode) => {
      if (fn.body === null) return;
      const variables = context.sourceCode.getDeclaredVariables(fn);
      for (const item of fn.params) {
        const param = item.type === "AssignmentPattern" ? item.left : item;
        if (param.type !== "Identifier") continue;
        const type = param.typeAnnotation?.typeAnnotation;
        if (type === undefined) continue;
        const mutators = mutableCollection(type);
        if (mutators === undefined) continue;
        const variable = variables.find(({ name }) => name === param.name);
        if (variable === undefined || variable.references.some((reference) => reference.isRead() && canMutate(reference.identifier, mutators))) continue;
        const text = context.sourceCode.getText(type);
        const replacement = type.type === "TSArrayType" ? `readonly ${text}` : `Readonly${text}`;
        context.report({ node: type, message: `Parameter \`${param.name}\` need not be mutable. Use \`${replacement}\`.` });
      }
    };
    return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check };
  },
};

export default {
  meta: { name: "data-shape" },
  rules: {
    "no-reduce-accumulator-copy": noReduceAccumulatorCopy,
    "no-shell-in-strings": noShellInStrings,
    "readonly-collection-param": readonlyCollectionParam,
    "schema-twin": schemaTwin,
  },
} satisfies Plugin;
