# mw-sdn-p1-extract-data 1.0.0

Extract a subset of a JSON object following the DPMDP p1ExtractData interface.
The caller selects the active function profile. This module has no application,
database or network dependencies. It imports the ONF UUID and local ID constants
from onf-core-model-ap.

~~~js
const { run } = require("mw-sdn-p1-extract-data");
const result = await run({
  "data-structure": { uuid: "device", ports: [{ "local-id": "1", status: "up", other: 2 }] },
  "fields-filter-string": "ports(status)"
});
if (typeof result === "string") throw new Error(result);
const filtered = result["filtered-data-structure"];
~~~

Selectors support semicolon-separated fields, nested parentheses, slash paths,
namespace-qualified names and comma separators used by the earlier filter.
The JavaScript aliases dataStructure and fieldsFilterString are accepted.
Matching ancestors retain uuid and local-id. Arrays keep matching entries in
source order. Explicitly selected empty containers, nulls and falsy values are
preserved. An unmatched request returns the contract error string. Whole selected
branches are copied recursively. No unselected branch is cloned. The bounded
cache stores only compiled selectors, never input data or output references.

Run npm test for an installed-package smoke test.
