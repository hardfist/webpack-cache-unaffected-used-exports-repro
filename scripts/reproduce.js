"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const rspack = require("@rspack/core");
const webpack = require("webpack");

const root = path.resolve(__dirname, "..");
const fixtures = path.join(root, "src");
const temporaryRoot = path.join(root, ".tmp");

const runCompiler = (compiler, options) =>
  new Promise((resolve, reject) => {
    const callback = (error, stats) => {
      if (error) return reject(error);
      if (stats.hasErrors()) {
        return reject(new Error(stats.toString({ all: false, errors: true })));
      }
      resolve();
    };
    compiler.run(callback, options);
  });

const closeCompiler = (compiler) =>
  new Promise((resolve, reject) => {
    compiler.close((error) => (error ? reject(error) : resolve()));
  });

const readBundle = (filename) => {
  const output = childProcess.execFileSync(process.execPath, [filename], {
    encoding: "utf8"
  });
  return JSON.parse(output).value;
};

const runScenario = async (name, bundler, extraOptions = {}) => {
  const context = path.join(temporaryRoot, name);
  const sourceDirectory = path.join(context, "src");
  const entryFile = path.join(sourceDirectory, "index.js");
  const leafFile = path.join(sourceDirectory, "leaf.js");
  const bundleFile = path.join(context, "dist", "bundle.js");

  fs.rmSync(context, { force: true, recursive: true });
  fs.mkdirSync(sourceDirectory, { recursive: true });
  fs.copyFileSync(path.join(fixtures, "index.js"), entryFile);
  fs.copyFileSync(path.join(fixtures, "leaf.js"), leafFile);

  const stableTime = new Date(Date.now() - 10000);
  fs.utimesSync(entryFile, stableTime, stableTime);
  fs.utimesSync(leafFile, stableTime, stableTime);

  const compiler = bundler({
    mode: "development",
    target: "node",
    context,
    entry: "./src/index.js",
    cache: { type: "memory" },
    optimization: {
      concatenateModules: false,
      mangleExports: false,
      minimize: false,
      usedExports: true
    },
    output: {
      path: path.dirname(bundleFile),
      filename: path.basename(bundleFile)
    },
    ...extraOptions
  });

  try {
    await runCompiler(compiler);
    const first = readBundle(bundleFile);

    fs.copyFileSync(path.join(fixtures, "index.updated.js"), entryFile);
    const modifiedFiles = new Set([entryFile]);
    compiler.modifiedFiles = modifiedFiles;
    compiler.inputFileSystem.purge(entryFile);

    await runCompiler(compiler, { modifiedFiles });
    return [first, readBundle(bundleFile)];
  } finally {
    await closeCompiler(compiler);
  }
};

const main = async () => {
  fs.rmSync(temporaryRoot, { force: true, recursive: true });

  const control = await runScenario("webpack-control", webpack, {
    experiments: { cacheUnaffected: false }
  });
  const broken = await runScenario("webpack-cache-unaffected", webpack, {
    experiments: { cacheUnaffected: true }
  });
  const rspackResult = await runScenario("rspack", rspack, {
    incremental: true
  });

  assert.deepEqual(control, ["foo", "bar"]);
  assert.deepEqual(broken, ["foo", undefined]);
  assert.deepEqual(rspackResult, ["foo", "bar"]);

  console.log("webpack control:        ", control);
  console.log("webpack cacheUnaffected:", broken);
  console.log("rspack incremental:     ", rspackResult);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
