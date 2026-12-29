const assert = require("node:assert/strict");
const format = require(".");
const measurement = { "oversized-frames-ingress": "42" };
const result = format({ "result-cc": {
  equipment: [], "equipment-augment-1-0:control-construct-pac": { "external-label": "device" },
  "batch-timestamp": "2026-01-01T00:00:00Z",
  "logical-termination-point": [{ uuid: "ec", "layer-protocol": [{
    "layer-protocol-name": "ETHERNET_CONTAINER_LAYER",
    "ethernet-container-2-0:ethernet-container-pac": {
      "ethernet-container-historical-performances": { "historical-performance-data-list": [measurement] }
    }
  }] }]
} });
assert.equal(result["format-name"], "apt-output-format");
const ec = result["output-format"]["ethernet-container-list"][0];
assert.equal(ec["ethernet-container-performance-measurements-list"][0]["oversized-frames-ingress"], 42);
assert.equal(measurement["oversized-frames-ingress"], "42");
