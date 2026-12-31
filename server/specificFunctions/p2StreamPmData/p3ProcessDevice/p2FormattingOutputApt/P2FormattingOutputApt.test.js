const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const format = require(".");
const previous = require("../../../p1StreamPmData/p1ProcessDevice/p1FormattingOutputApt/P1FormattingOutputApt");
const fixture = require("../../../p1StreamPmData/p1ProcessDevice/p1FormattingOutputApt/datasets/cc_clean_CO01715.json");

const counters = ["oversized-frames-ingress", "undersized-frames-ingress",
  "jabber-frames-ingress", "unknown-protocol-frames-input"];

function convert(record) {
  const result = format({ "result-cc": {
    equipment: [], "equipment-augment-1-0:control-construct-pac": { "external-label": "site" },
    "batch-timestamp": "2026-12-29T00:00:00Z",
    [attrs.CONTROL_CONSTRUCT.LOGICAL_TERMINATION_POINT]: [{ [attrs.GLOBAL_CLASS.UUID]: "ec", [attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL]: [{
      [attrs.LAYER_PROTOCOL.LAYER_PROTOCOL_NAME]: "ETHERNET_CONTAINER_LAYER",
      "ethernet-container-2-0:ethernet-container-pac": {
        "ethernet-container-historical-performances": { "historical-performance-data-list": [record] }
      }
    }] }]
  } });
  if (typeof result === "string") return result;
  return result["output-format"]["ethernet-container-list"][0]["ethernet-container-performance-measurements-list"][0];
}

test("preserves v1.1 mappings and batch timestamps on CO01715", () => {
  const input = { "result-cc": fixture };
  const output = format(input);
  expect(output).toEqual(previous(input));
  expect(output["output-format"]["air-interface-list"]).toHaveLength(3);
  expect(output["output-format"]["ethernet-container-list"]).toHaveLength(11);
  for (const air of output["output-format"]["air-interface-list"]) {
    expect(air["retrieval-timestamp"]).toBe(fixture["batch-timestamp"]);
  }
});
test.each(counters)("converts %s without changing source or unrelated counters", name => {
  const record = Object.freeze({ [name]: "0007", "total-bytes-input": "9007199254740993" });
  expect(convert(record)).toEqual({ ...record, [name]: 7 });
  expect(convert({ "performance-data": record })["performance-data"][name]).toBe(7);
  expect(record[name]).toBe("0007");
  for (const value of [0, -1, Number.MAX_SAFE_INTEGER]) expect(convert({ [name]: value })[name]).toBe(value);
});
test.each(["", "3.5", "10abc", "9007199254740992", null, false, NaN, 1.5])("rejects invalid counter %p", value => {
  expect(convert({ [counters[0]]: value })).toBe("resultCc invalid");
});
test("missing counters stay absent", () => expect(convert({})).toEqual({}));
test("distinguishes missing and invalid CCs", () => {
  expect(format({})).toBe("resultCc not provided");
  expect(format({ "result-cc": {} })).toBe("resultCc invalid");
});
