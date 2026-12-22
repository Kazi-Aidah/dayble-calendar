import { build } from "esbuild";
import { readdirSync, rmSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const testsDir = path.join(root, "tests");
const outDir = path.join(root, ".test-dist");

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const entries = readdirSync(testsDir)
    .filter((f) => f.endsWith(".test.ts"))
    .map((f) => path.join("tests", f));

await build({
    entryPoints: entries,
    outdir: outDir,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node18",
    sourcemap: "inline",
    outExtension: { ".js": ".mjs" },
    plugins: [
        {
            name: "mock-obsidian",
            setup(b) {
                b.onResolve({ filter: /^obsidian$/ }, () => ({
                    path: path.join(testsDir, "obsidian-mock.ts"),
                }));
            },
        },
    ],
});

const files = readdirSync(outDir)
    .filter((f) => f.endsWith(".mjs"))
    .map((f) => path.join(outDir, f));

const result = spawnSync(process.execPath, ["--test", ...files], {
    stdio: "inherit",
    // Force a negative UTC offset so date-only parsing regressions (UTC off-by-one) fail.
    env: { ...process.env, TZ: "America/New_York" },
});

process.exit(result.status ?? 1);
