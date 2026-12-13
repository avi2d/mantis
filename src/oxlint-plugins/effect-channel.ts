import type { Context, CreateRule, ESTree, Plugin } from "@oxlint/plugins";
import { isFunction, propertyName } from "./ast.js";

const noThrow: CreateRule = {
  create(context) {
    return {
      ThrowStatement(node) {
        context.report({ node, message: "Use Effect.fail with a typed error instead of throwing." });
      },
    };
  },
};

const noTryCatch: CreateRule = {
  create(context) {
    return {
      CatchClause(node) {
        context.report({ node, message: "Use Effect.try or Effect.tryPromise, then recover from the typed error." });
      },
    };
  },
};

const escapes = new Set(["ignore", "ignoreCause", "catchCause", "catchCauseIf", "catchCauseFilter"]);
const recoveries = new Set(["catch", "catchEager", "orElseSucceed"]);
type EffectBinding = { kind: "module" } | { kind: "method"; name: string };

function effectBinding(source: string, specifier: ESTree.ImportDeclarationSpecifier): EffectBinding | undefined {
  if (specifier.type !== "ImportSpecifier") {
    return source === "effect/Effect" && specifier.type === "ImportNamespaceSpecifier" ? { kind: "module" } : undefined;
  }
  if (specifier.importKind === "type") return undefined;
  const name = propertyName(specifier.imported, false);
  if (source === "effect") return name === "Effect" ? { kind: "module" } : undefined;
  return name === undefined ? undefined : { kind: "method", name };
}

function ignoresError(source: Pick<Context["sourceCode"], "getDeclaredVariables">, handler: ESTree.Argument | undefined) {
  if (!isFunction(handler)) return false;
  const parameter = handler.params.at(0);
  if (parameter === undefined) return true;
  if (parameter.type !== "Identifier") return false;
  const variable = source.getDeclaredVariables(handler).find((candidate) => candidate.name === parameter.name);
  return variable !== undefined && !variable.references.some((reference) => reference.isRead());
}

function checkMethod(context: Pick<Context, "report" | "sourceCode">, node: ESTree.Node, name: string) {
  const call = node.parent;
  if (escapes.has(name) || (recoveries.has(name) && call?.type === "CallExpression" && call.callee === node &&
    ignoresError(context.sourceCode, call.arguments.at(-1)))) {
    context.report({ node, message: `Effect.${name} discards the typed error or can hide defects. Handle typed errors or keep the result as a value.` });
  }
}

function checkBinding(context: Pick<Context, "report" | "sourceCode">, declaration: ESTree.Node, local: string, effect: EffectBinding) {
  const variables = context.sourceCode.getDeclaredVariables(declaration);
  const variable = variables.find((candidate) => candidate.name === local);
  for (const reference of variable?.references ?? []) {
    const node = reference.identifier;
    const parent = node.parent;
    if (!reference.isRead() || parent.type === "TSTypeQuery" || parent.type === "TSQualifiedName") continue;
    if (effect.kind === "method") checkMethod(context, node, effect.name);
    else if (parent.type === "MemberExpression" && parent.object === node) {
      const name = propertyName(parent.property, parent.computed);
      if (name !== undefined) checkMethod(context, parent, name);
    } else if (parent.type === "VariableDeclarator" && parent.init === node &&
      parent.parent.type === "VariableDeclaration" && parent.parent.kind === "const") {
      followAlias(context, parent);
    }
  }
}

function followAlias(context: Pick<Context, "report" | "sourceCode">, declaration: ESTree.VariableDeclarator) {
  if (declaration.id.type === "Identifier") checkBinding(context, declaration, declaration.id.name, { kind: "module" });
  if (declaration.id.type !== "ObjectPattern") return;
  for (const property of declaration.id.properties) {
    if (property.type !== "Property" || property.value.type !== "Identifier") continue;
    const name = propertyName(property.key, property.computed);
    if (name !== undefined) checkBinding(context, declaration, property.value.name, { kind: "method", name });
  }
}

const noErrorChannelEscape: CreateRule = {
  create(context) {
    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (node.importKind === "type" || (source !== "effect" && source !== "effect/Effect")) return;
        for (const specifier of node.specifiers) {
          const effect = effectBinding(source, specifier);
          if (effect !== undefined) checkBinding(context, specifier, specifier.local.name, effect);
        }
      },
    };
  },
};

export default {
  meta: { name: "effect-channel" },
  rules: {
    "no-throw": noThrow,
    "no-try-catch": noTryCatch,
    "no-error-channel-escape": noErrorChannelEscape,
  },
} satisfies Plugin;
