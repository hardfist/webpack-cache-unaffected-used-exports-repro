"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const webpack = require("webpack");

const root = path.resolve(__dirname, "..");
const temporaryRoot = path.join(root, ".tmp");

const firstEntry = `import { foo } from "./leaf.js";
console.log(JSON.stringify({ value: foo }));
`;

const secondEntry = `import { bar } from "./leaf.js";
console.log(JSON.stringify({ value: bar }));
`;

const leaf = `export const foo = "foo";
export const bar = "bar";
`;

const executeBundle = (filename) => {
  const stdout = childProcess.execFileSync(process.execPath, [filename], {
    encoding: "utf8"
  });
  return JSON.parse(stdout);
};

const closeWatching = (watching) =>
  new Promise((resolve, reject) => {
    watching.close((error) => (error ? reject(error) : resolve()));
  });

const inspectBuild = (stats) => {
  const compilation = stats.compilation;
  const leafModule = [...compilation.modules].find((module) =>
    module.identifier().endsWith("/src/leaf.js")
  );
  const runtime = [...compilation.chunkGraph.getModuleRuntimes(leafModule)][0];
  const usedExports = compilation.moduleGraph
    .getExportsInfo(leafModule)
    .getUsedExports(runtime);

  return {
    codeGenerated: compilation.codeGeneratedModules.has(leafModule),
    hash: compilation.chunkGraph.getModuleHash(leafModule, runtime),
    usedExports:
      usedExports === true || usedExports === null
        ? usedExports
        : [...usedExports].sort(),
    value: executeBundle(
      path.join(compilation.outputOptions.path, compilation.outputOptions.filename)
    ).value
  };
};

const runScenario = (name, cacheUnaffected) => {
  const context = path.join(temporaryRoot, name);
  const sourceDirectory = path.join(context, "src");
  const outputDirectory = path.join(context, "dist");
  const entryFile = path.join(sourceDirectory, "index.js");

  fs.rmSync(context, { force: true, recursive: true });
  fs.mkdirSync(sourceDirectory, { recursive: true });
  fs.writeFileSync(entryFile, firstEntry);
  fs.writeFileSync(path.join(sourceDirectory, "leaf.js"), leaf);

  const compiler = webpack({
    mode: "development",
    target: "node",
    context,
    entry: "./src/index.js",
    cache: {
      type: "memory"
    },
    experiments: {
      cacheUnaffected
    },
    optimization: {
      concatenateModules: false,
      mangleExports: false,
      minimize: false,
      usedExports: true
    },
    output: {
      path: outputDirectory,
      filename: "bundle.js"
    }
  });

  return new Promise((resolve, reject) => {
    const results = [];
    let watching;
    const timeout = setTimeout(() => {
      if (watching) watching.close(() => {});
      reject(new Error(`${name} timed out waiting for the second compilation`));
    }, 30000);

    const finish = async (error, value) => {
      clearTimeout(timeout);
      try {
        if (watching) await closeWatching(watching);
      } catch (closeError) {
        reject(closeError);
        return;
      }
      if (error) reject(error);
      else resolve(value);
    };

    watching = compiler.watch({ aggregateTimeout: 0 }, (error, stats) => {
      if (error) {
        finish(error);
        return;
      }
      if (stats.hasErrors()) {
        finish(new Error(stats.toString({ all: false, errors: true })));
        return;
      }

      results.push(inspectBuild(stats));
      if (results.length === 1) {
        // The watch callback runs before webpack installs the next watcher.
        setTimeout(() => fs.writeFileSync(entryFile, secondEntry), 100);
      } else if (results.length === 2) {
        finish(null, results);
      }
    });
  });
};

const main = async () => {
  fs.rmSync(temporaryRoot, { force: true, recursive: true });

  const control = await runScenario("control", false);
  assert.deepEqual(
    control.map(({ value }) => value),
    ["foo", "bar"]
  );

  const broken = await runScenario("cache-unaffected", true);
  assert.deepEqual(
    broken.map(({ value }) => value),
    ["foo", "foo"]
  );

  console.log("control (cacheUnaffected=false):", control);
  console.log("broken  (cacheUnaffected=true): ", broken);
  console.log("\nBug reproduced: the second cached build should return 'bar'.");
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
