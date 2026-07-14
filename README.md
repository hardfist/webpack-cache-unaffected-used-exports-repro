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

## Run

```sh
npm install
npm test
```

The test runs two compilations through the same long-lived `Compiler` instance:

1. A control with `usedExports: true` and `cacheUnaffected: false`.
2. The same configuration with `cacheUnaffected: true`.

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

The test also inspects the leaf module after each compilation. The stable,
externally relevant second-compilation state is:

| Configuration | Leaf rebuilt | Module hash | Code generated | Runtime value |
| --- | --- | --- | --- | --- |
| `cacheUnaffected: false` | no | changed | yes | `bar` |
| `cacheUnaffected: true` | no | unchanged | no | `undefined` |

With `cacheUnaffected` enabled, the unchanged leaf retains module-local cached
results from the first compilation. Its old module hash is reused and code
generation returns first-compilation output. Although the updated entry source
asks for `bar`, the emitted leaf still exports only `foo`. Reading `bar` therefore
produces `undefined`; `JSON.stringify` omits the property and prints `{}`.

The upstream guard prevents this stale-cache combination from silently emitting
incorrect bundles.
