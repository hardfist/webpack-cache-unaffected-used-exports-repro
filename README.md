# webpack `cacheUnaffected` + `usedExports` stale output reproduction

This repository demonstrates why webpack 5.108.4 rejects using
`experiments.cacheUnaffected` together with `optimization.usedExports`.

The install script applies one intentionally unsafe patch: it removes this guard
from `FlagDependencyUsagePlugin` and changes no other webpack source:

```js
if (compilation.moduleMemCaches) {
  throw new Error(
    "optimization.usedExports can't be used with cacheUnaffected as export usage is a global effect"
  );
}
```

Rspack 2.1.3 is included as a comparison using its full incremental mode with
`optimization.usedExports: true`.

## Run

```sh
npm ci
npm test
```

The fixture code lives in `src/`. The script copies `src/index.js` and
`src/leaf.js` into a temporary directory, compiles them, then replaces the entry
with `src/index.updated.js` and compiles again through the same long-lived
`Compiler` instance. The second run receives the same `modifiedFiles` entry that
a watcher would report.

It runs the same two compilations in three configurations:

1. A control with `usedExports: true` and `cacheUnaffected: false`.
2. Patched webpack with `usedExports: true` and `cacheUnaffected: true`.
3. Rspack with `usedExports: true` and `incremental: true`.

Each starts with an entry importing `foo`:

```js
import { foo } from "./leaf.js";
console.log(JSON.stringify({ value: foo }));
```

The entry is then changed to import `bar`, while `leaf.js` remains unchanged:

```js
import { bar } from "./leaf.js";
console.log(JSON.stringify({ value: bar }));
```

Expected output from the second compilation:

```text
{ value: "bar" }
```

Observed from the patched build with `cacheUnaffected: true`:

```text
{}
```

The second-compilation results are:

| Configuration | Runtime value |
| --- | --- |
| webpack `cacheUnaffected: false` | `bar` |
| patched webpack `cacheUnaffected: true` | `undefined` |
| Rspack `incremental: true` | `bar` |

With `cacheUnaffected` enabled, the unchanged leaf retains module-local cached
results from the first compilation. Although the updated entry asks for `bar`,
the emitted leaf still exports only `foo`. Reading `bar` therefore produces
`undefined`; `JSON.stringify` omits the property and prints `{}`.

The upstream webpack guard prevents this stale-cache combination from silently
emitting incorrect bundles. Rspack's incremental implementation returns `bar`
for the same source transition and export-usage optimization.
