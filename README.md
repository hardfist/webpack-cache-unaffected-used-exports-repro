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

The test runs two watch compilations:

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
{ value: "foo" }
```

The test also inspects the leaf module after each compilation. The important
second-compilation state is:

| Configuration | Used exports | Module hash | Code generated | Runtime value |
| --- | --- | --- | --- | --- |
| `cacheUnaffected: false` | `bar` | changed | yes | `bar` |
| `cacheUnaffected: true` | `foo` | unchanged | no | `foo` |

With `cacheUnaffected` enabled, the unchanged leaf retains module-local cached
dependency analysis from the first compilation. The global used-export analysis
therefore leaves `foo` marked as used, its old module hash is reused, and code
generation returns first-compilation results. Although the updated entry source
asks for `bar`, the second emitted bundle still contains a `.foo` access and
marks `bar` as an unused export, producing the stale value `foo`.

The upstream guard prevents this stale-cache combination from silently emitting
incorrect bundles.
