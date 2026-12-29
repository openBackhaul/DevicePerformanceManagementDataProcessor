# mw-sdn-p2-formatting-output-apt

DPMDP p2FormattingOutputApt 1.0.0. CommonJS, no runtime dependencies.

~~~js
const format = require("mw-sdn-p2-formatting-output-apt");
const result = format({ "result-cc": resultCc });
if (typeof result === "string") throw new Error(result);
const payload = result["output-format"];
~~~

The caller checks the function profile before invocation. The formatter retains
the existing APT wrapper and batch timestamp mapping. Oversized, undersized,
jabber ingress and unknown protocol input frame counters are integers. Missing
counters stay absent. Invalid and unsafe integers return resultCc invalid.
Run npm test for a dependency-free smoke check.
