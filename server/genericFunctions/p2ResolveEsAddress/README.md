# mw-sdn-p2-resolve-es-address

DPMDP p2ResolveEsAddress 1.0.0. CommonJS, Node 16 or newer, no runtime dependencies.

~~~js
const { run } = require("mw-sdn-p2-resolve-es-address");
const { esAddress } = await run({ parameters, configFile, esName: "mwdiEsClient" });
~~~

Pass the resolver subtree with its parameter array and a wrapped or unwrapped
control construct. The function follows the first server LTP from ES to HTTP
and TCP. It performs no network I/O. The result contains url, api-key,
index-alias, operational-state, life-cycle-state and optional service-records-policy.
Treat the result as confidential. Invalid references reject with the errors
in the [interface](https://github.com/openBackhaul/DevicePerformanceManagementDataProcessor/blob/v1.2.0_spec/spec/Functions/p2StreamPmData/p2ResolveEsAddress/1.0.0/interface.yaml).

Run npm test for the dependency-free smoke test. The repository Jest suite
also checks the published configuration and all contract errors.
