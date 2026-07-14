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
// This comment also makes the second input a different size.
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

const closeCompiler = (compiler) =>
  new Promise((resolve, reject) => {
    compiler.close((error) => (error ? reject(error) : resolve()));
  });

const runCompiler = (compiler) =>
  new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      if (error) {
        reject(error);
      } else if (stats.hasErrors()) {
        reject(new Error(stats.toString({ all: false, errors: true })));
      } else {
        resolve(stats);
      }
    });
  });

const inspectBuild = (stats, entryFile, leafFile) => {
  const compilation = stats.compilation;
  const entryModule = [...compilation.modules].find(
    (module) => module.resource === entryFile
  );
  const leafModule = [...compilation.modules].find(
    (module) => module.resource === leafFile
  );
  assert.ok(entryModule, "entry module was not found");
  assert.ok(leafModule, "leaf module was not found");
  const runtime = [...compilation.chunkGraph.getModuleRuntimes(leafModule)][0];

  return {
    entrySource: entryModule.originalSource().source().toString(),
    built: compilation.builtModules.has(leafModule),
    codeGenerated: compilation.codeGeneratedModules.has(leafModule),
    hash: compilation.chunkGraph.getModuleHash(leafModule, runtime),
    value: executeBundle(
      path.join(compilation.outputOptions.path, compilation.outputOptions.filename)
    ).value
  };
};

const runScenario = async (name, cacheUnaffected) => {
  const context = path.join(temporaryRoot, name);
  const sourceDirectory = path.join(context, "src");
  const outputDirectory = path.join(context, "dist");
  const entryFile = path.join(sourceDirectory, "index.js");

  fs.rmSync(context, { force: true, recursive: true });
  fs.mkdirSync(sourceDirectory, { recursive: true });
  fs.writeFileSync(entryFile, firstEntry);
  const leafFile = path.join(sourceDirectory, "leaf.js");
  fs.writeFileSync(leafFile, leaf);
  const stableTime = new Date(Date.now() - 10000);
  fs.utimesSync(entryFile, stableTime, stableTime);
  fs.utimesSync(leafFile, stableTime, stableTime);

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

  try {
    const firstStats = await runCompiler(compiler);
    const { entrySource: firstSource, ...firstResult } = inspectBuild(
      firstStats,
      entryFile,
      leafFile
    );
    assert.equal(firstSource, firstEntry);

    fs.writeFileSync(entryFile, secondEntry);
    compiler.inputFileSystem.purge(entryFile);

    const secondStats = await runCompiler(compiler);
    const { entrySource: secondSource, ...secondResult } = inspectBuild(
      secondStats,
      entryFile,
      leafFile
    );
    assert.equal(secondSource, secondEntry);
    return [firstResult, secondResult];
  } finally {
    await closeCompiler(compiler);
  }
};

const main = async () => {
  fs.rmSync(temporaryRoot, { force: true, recursive: true });

  const control = await runScenario("control", false);
  assert.deepEqual(
    control.map(({ value }) => value),
    ["foo", "bar"]
  );
  assert.notEqual(control[0].hash, control[1].hash);
  assert.equal(control[1].built, false);
  assert.equal(control[1].codeGenerated, true);

  const broken = await runScenario("cache-unaffected", true);
  assert.deepEqual(
    broken.map(({ value }) => value),
    ["foo", undefined]
  );
  assert.equal(broken[0].hash, broken[1].hash);
  assert.equal(broken[1].built, false);
  assert.equal(broken[1].codeGenerated, false);

  console.log("control (cacheUnaffected=false):", control);
  console.log("broken  (cacheUnaffected=true): ", broken);
  console.log("\nBug reproduced: the second cached build should return 'bar'.");
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
