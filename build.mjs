// Bundles the SDK for direct browser use (examples, CDN). Heavy modules are split into lazy chunks.
import { build } from "esbuild";
await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outdir: "dist",
  minify: true,
  sourcemap: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
await build({
  entryPoints: ["src/react.tsx"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: "dist/react.js",
  external: ["react", "react/jsx-runtime", "./index.ts"],
  jsx: "automatic",
});
import { readFileSync, writeFileSync } from "node:fs";
writeFileSync("dist/react.js", readFileSync("dist/react.js", "utf8").replaceAll('"./index.ts"', '"./index.js"'));
