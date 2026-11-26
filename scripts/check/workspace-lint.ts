import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { RuleTester } from "oxlint/plugins-dev";
import { ROOT } from "../internal/root.ts";

type Rule = Parameters<RuleTester["run"]>[1];
type CreateRule = NonNullable<Rule["create"]>;
type RuleContext = Parameters<CreateRule>[0];
type Visitor = ReturnType<CreateRule>;
type Node = Parameters<NonNullable<Visitor[string]>>[0];

const RUNNER_CONNECTION = "@kipivo/runtime/local/connection";
const SERVER_PACKAGES = new Set([
  "@kipivo/auth",
  "@kipivo/cache",
  "@kipivo/core",
  "@kipivo/db",
  "@kipivo/email",
  "@kipivo/orpc",
  "@kipivo/secrets",
  "@kipivo/storage",
]);
const SHARED_ENTRIES = new Set([
  "@kipivo/auth/errors",
  "@kipivo/auth/native",
  "@kipivo/auth/oauth-scopes",
  "@kipivo/email/settings",
  "@kipivo/email/templates",
  "@kipivo/orpc/client",
  "@kipivo/orpc/errors",
]);
const SERVER_ONLY_SHARED_ENTRIES = new Set([
  "@kipivo/shared/job-worker",
  "@kipivo/shared/ssrf-safe-fetch",
]);

function repoPath(file: string) {
  return relative(ROOT, file).split(sep).join("/");
}

function isWebServerModule(file: string, context: RuleContext) {
  return (
    /^apps\/web\/src\/.+\.server\.tsx?$/.test(file) &&
    context.sourceCode.ast.body.some(
      (statement) =>
        statement.type === "ImportDeclaration" &&
        statement.importKind !== "type" &&
        !statement.specifiers.length &&
        statement.source.value === "@tanstack/react-start/server-only",
    )
  );
}

function workspaceImports(context: RuleContext): Visitor {
  const importer = repoPath(context.filename);
  const isTest = /\.test\.[cm]?[jt]sx?$/.test(importer);
  const webServer = isWebServerModule(importer, context) || importer === "apps/web/src/server.ts";
  const webClient = importer.startsWith("apps/web/src/") && !webServer;
  const apiRoute = importer.startsWith("apps/api/src/routes/") && !isTest;
  const clientRuntime = importer.startsWith("packages/client-runtime/src/") && !isTest;
  const contract = importer.startsWith("packages/contract/src/");
  const core = importer.startsWith("packages/core/src/");

  function checkDependency(node: Node, specifier: string) {
    if (core && !isTest && /^(?:drizzle-orm|postgres|hono|@orpc\/[^/]+)(?:\/|$)/.test(specifier)) {
      context.report({
        node,
        message: `Core cannot depend on ${specifier}. Keep database and HTTP adapters in their owning workspaces.`,
      });
      return;
    }
    if (apiRoute && /^(?:@kipivo\/cache|ioredis)(?:\/|$)/.test(specifier)) {
      context.report({
        node,
        message: `API routes cannot access ${specifier} directly. Route cache operations through domain services in apps/api/src/runtime.`,
      });
      return;
    }
    if ((webClient && !isTest) || clientRuntime) {
      if (specifier.startsWith("node:") || SERVER_ONLY_SHARED_ENTRIES.has(specifier)) {
        context.report({
          node,
          message: `${specifier} is server-only and cannot be imported in browser or shared client runtime code.`,
        });
        return;
      }
    }
    if (!specifier.startsWith("@kipivo/")) return;
    const workspace = specifier.split("/", 2).join("/");
    const serverOnly = SERVER_PACKAGES.has(workspace) && !SHARED_ENTRIES.has(specifier);
    if ((webClient || clientRuntime) && serverOnly) {
      context.report({
        node,
        message: `${specifier} is server-only. Use a browser-safe export or a marked Web server module.`,
      });
    } else if (contract && (serverOnly || workspace === "@kipivo/orpc")) {
      context.report({
        node,
        message: `The public contract cannot depend on ${specifier}. Define its API with shared schemas.`,
      });
    } else if (
      core &&
      workspace !== "@kipivo/core" &&
      (serverOnly || workspace === "@kipivo/orpc" || workspace === "@kipivo/contract")
    ) {
      context.report({
        node,
        message: `Core cannot depend on ${specifier}. Use domain types and inject repository operations.`,
      });
    }
  }

  function check(node: Node | null | undefined) {
    if (!node) return;
    const value =
      node.type === "TemplateLiteral" && node.expressions.length === 0
        ? node.quasis[0].value.cooked
        : node.type === "Literal"
          ? node.value
          : undefined;
    if (typeof value !== "string") return;
    const [specifier] = value.split(/[?#]/, 1);

    const target =
      specifier.startsWith(".") || isAbsolute(specifier)
        ? repoPath(resolve(dirname(context.filename), specifier))
        : "";
    const owner = /^((?:apps|packages|tests)\/[^/]+|scripts)(?:\/|$)/.exec(target)?.[1];
    if (
      (owner && !importer.startsWith(owner + "/")) ||
      /^@kipivo\/[^/]+\/src(?:\/|$)/.test(specifier)
    ) {
      context.report({ node, message: "Import another workspace through its package exports." });
      return;
    }

    checkDependency(node, specifier);
    if (
      specifier !== RUNNER_CONNECTION &&
      !/^packages\/runtime\/src\/local\/connection(?:\.[cm]?[jt]s)?$/.test(target)
    )
      return;
    if (importer.startsWith("packages/runtime/") || importer.startsWith("apps/cli/")) return;
    if (webServer) return;
    context.report({
      node,
      message: "The local runtime is private to the CLI and marked Web server modules.",
    });
  }

  return dependencyVisitors(check);
}

function dependencyVisitors(check: (node: Node | null | undefined) => void): Visitor {
  const checkSource = (node: Node) => {
    if ("source" in node) check(node.source);
  };
  return {
    ImportDeclaration: checkSource,
    ExportNamedDeclaration: checkSource,
    ExportAllDeclaration: checkSource,
    ImportExpression: checkSource,
    TSImportType: checkSource,
    TSExternalModuleReference: (node) => check(node.expression),
    CallExpression(node) {
      if (node.callee.type === "Identifier" && node.callee.name === "require")
        check(node.arguments[0]);
    },
  };
}

function staticPath(node: Node | undefined): string {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral") return node.quasis[0].value.cooked ?? "";
  if (node?.type === "BinaryExpression" && node.operator === "+") return staticPath(node.left);
  if (
    node?.type === "NewExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "Request"
  ) {
    return staticPath(node.arguments[0]);
  }
  return "";
}

function noRawLocalFetch(context: RuleContext): Visitor {
  const file = repoPath(context.filename);
  if (!file.startsWith("apps/web/src/") || isWebServerModule(file, context)) return {};
  return {
    CallExpression(node) {
      const { callee } = node;
      const fetchCall =
        (callee.type === "Identifier" && callee.name === "fetch") ||
        (callee.type === "MemberExpression" &&
          callee.object.type === "Identifier" &&
          ["window", "globalThis", "self"].includes(callee.object.name) &&
          (callee.computed
            ? staticPath(callee.property) === "fetch"
            : callee.property.type === "Identifier" && callee.property.name === "fetch"));
      if (!fetchCall) return;
      const path = staticPath(node.arguments[0]);
      if (
        /^\/api\/local(?:[/?#]|$)/.test(path) &&
        file !== "apps/web/src/features/runs/client.ts"
      ) {
        context.report({
          node,
          message: "Call local runner endpoints through the Web runner client.",
        });
      } else if (/^\/rpc(?:[/?#]|$)/.test(path)) {
        context.report({ node, message: "Call RPC endpoints through @kipivo/orpc/client." });
      }
    },
  };
}

function uiPrimitiveBoundary(context: RuleContext): Visitor {
  const file = repoPath(context.filename);
  if (!/^(?:apps\/(?:web|desktop)|packages\/workbench)\/src\//.test(file)) return {};
  return dependencyVisitors((node) => {
    if (node && /^@base-ui\/react(?:[/#?]|$)/.test(staticPath(node))) {
      context.report({ node, message: "Use the shared primitives from @kipivo/ui." });
    }
  });
}

export default {
  meta: { name: "kipivo" },
  rules: {
    "workspace-imports": { create: workspaceImports },
    "no-raw-local-fetch": { create: noRawLocalFetch },
    "ui-primitive-boundary": { create: uiPrimitiveBoundary },
  },
};
