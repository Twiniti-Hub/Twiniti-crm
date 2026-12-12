import * as esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(packageDir, "../..");

const workspacePackages = new Map([
  ["@twiniti/analytics", path.join(repoRoot, "packages/analytics/src/index.ts")],
  ["@twiniti/auth", path.join(repoRoot, "packages/auth/src/index.ts")],
  ["@twiniti/config", path.join(repoRoot, "packages/config/src/index.ts")],
  ["@twiniti/contracts", path.join(repoRoot, "packages/contracts/src/index.ts")],
  ["@twiniti/db", path.join(repoRoot, "packages/db/src/index.ts")],
  ["@twiniti/email", path.join(repoRoot, "packages/email/src/index.ts")],
  ["@twiniti/license-api", path.join(repoRoot, "packages/license-api/src/index.ts")]
]);

const workspacePlugin = {
  name: "twiniti-workspace",
  setup(build) {
    build.onResolve({ filter: /^@twiniti\// }, (args) => {
      const resolved = workspacePackages.get(args.path);
      if (resolved) {
        return { path: resolved };
      }
      return { external: true };
    });
  }
};

await esbuild.build({
  entryPoints: [path.join(packageDir, "src/server.ts")],
  outfile: path.join(packageDir, "dist/server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  logLevel: "info",
  sourcemap: true,
  minify: false,
  packages: "bundle",
  plugins: [workspacePlugin],
  external: ["pg-native"],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"
  }
});