"use strict";

const fs = require("node:fs");
const path = require("node:path");

const filename = require.resolve("webpack/lib/FlagDependencyUsagePlugin");
const source = fs.readFileSync(filename, "utf8");
const guard = `\t\t\t\t\tif (compilation.moduleMemCaches) {
\t\t\t\t\t\tthrow new Error(
\t\t\t\t\t\t\t"optimization.usedExports can't be used with cacheUnaffected as export usage is a global effect"
\t\t\t\t\t\t);
\t\t\t\t\t}

`;

if (source.includes(guard)) {
  fs.writeFileSync(filename, source.replace(guard, ""));
  console.log(`Patched ${path.relative(process.cwd(), filename)}`);
} else if (source.includes("const logger = compilation.getLogger(PLUGIN_LOGGER_NAME);")) {
  console.log("webpack is already patched");
} else {
  throw new Error("webpack source did not match the expected 5.108.4 layout");
}
