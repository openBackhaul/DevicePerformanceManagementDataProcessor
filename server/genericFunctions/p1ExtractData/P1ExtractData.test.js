const {
  GLOBAL_CLASS: { UUID },
  LOCAL_CLASS: { LOCAL_ID },
  CONTROL_CONSTRUCT: { LOGICAL_TERMINATION_POINT },
  LOGICAL_TERMINATION_POINT: { LAYER_PROTOCOL }
} = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const { run } = require(".");
const { loadFunctionParameters } = require("../../utils/functionTree");
const { applyFieldsFilter } = require("../../utils/fieldsFilter");
const cc = require("../p1CalculateUtilization/datasets/resultCC1.json");
const config = require("../../database/config.json");
const parameters = loadFunctionParameters(config, "p2FormattingOutputOnf");
const filters = parameters.parameter.filter(item => item.purpose === "fieldsFilter");
const extract = async (data, filter) => {
  const response = await run({ "data-structure": data, "fields-filter-string": filter });
  return response["filtered-data-structure"];
};

test.each([
  [null, "general processing error"],
  [{}, "dataStructure not provided"],
  [{ dataStructure: null }, "dataStructure not provided"],
  [{ dataStructure: [] }, "dataStructure invalid"],
  [{ dataStructure: 42 }, "dataStructure invalid"],
  [{ dataStructure: {} }, "fieldsFilterString not provided"],
  [{ dataStructure: {}, fieldsFilterString: 1 }, "fieldsFilterString invalid"],
  [{ dataStructure: { [UUID]: "x" }, fieldsFilterString: "absent" }, "filteredDataStructure could not be provided"]
])("returns the specified error for invalid input %#", async (input, message) => {
  expect(await run(input)).toBe(message);
});

test.each(["", "  ", "(", "foo(", "foo)", "foo()", "foo(a;)", "foo;;b", ";foo", "a//b",
  "a/", "foo(a)b", "foo bar", "foo::bar", "a(b(c)", "a[1]", "/a", "x:y:z"])(
  "rejects malformed selector %p", async fieldsFilterString => {
    expect(await run({ dataStructure: {}, fieldsFilterString })).toBe("fieldsFilterString invalid");
  });

test("filters nested lists and retains identifiers only on matched ancestors", async () => {
  const data = { [UUID]: "root", ports: [
    { [UUID]: "1", layers: [{ [LOCAL_ID]: "2", up: false, other: "no" }, { [LOCAL_ID]: "3" }] },
    { [UUID]: "2", layers: [{ [LOCAL_ID]: "4", other: 1 }] },
    { [UUID]: "3", layers: [{ localId: 0, up: true }] }
  ] };
  expect(await extract(data, "ports(layers(up))")).toEqual({ [UUID]: "root", ports: [
    { [UUID]: "1", layers: [{ [LOCAL_ID]: "2", up: false }] },
    { [UUID]: "3", layers: [{ localId: 0, up: true }] }
  ] });
});

test("supports slash paths, repeated parents and multiple namespace-qualified selectors", async () => {
  const data = { "ns:port": { [UUID]: "1", a: 0, b: null, c: "", d: [], e: {}, other: 2 } };
  const filter = " ns:port/a ; ns:port(b;c,d) ; ns:port/e ";
  expect(await run({ dataStructure: data, fieldsFilterString: filter })).toEqual({
    "filtered-data-structure": { "ns:port": { [UUID]: "1", a: 0, b: null, c: "", d: [], e: {} } }
  });
});

test.each(["a;a(b)", "a(b);a", "a(b);a(c)", "a(b,c)"])("merges selections %s", async filter => {
  expect(await extract({ a: { b: 1, c: 2 } }, filter)).toEqual({ a: { b: 1, c: 2 } });
});

test("does not read omitted branches or share selected branches with either consumer", async () => {
  const data = Object.freeze({ a: Object.freeze([{ b: { c: [1, 2] } }]),
    get omitted() { throw new Error("unselected"); } });
  const first = await extract(data, "a");
  const second = await extract(data, "a");
  first.a[0].b.c.push(3);
  expect(second.a[0].b.c).toEqual([1, 2]);
  expect(data.a[0].b.c).toEqual([1, 2]);
});
test("distinguishes runtime errors from invalid filter syntax", async () => {
  const dataStructure = { get item() { throw new Error("failed read"); } };
  expect(await run({ dataStructure, fieldsFilterString: "item" })).toBe("general processing error");
});
test("reads own keys only and treats special property names as data", async () => {
  const input = JSON.parse('{"__proto__":{"value":true},"constructor":4}');
  const result = await extract(input, "__proto__(value);constructor;toString");
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
  expect(JSON.stringify(result)).toBe(JSON.stringify(input));
});
test("matches wrapped and unwrapped control constructs", async () => {
  const root = "core-model-1-4:control-construct";
  const data = { [root]: { [UUID]: "a", item: 1, other: 2 } };
  const expected = { [root]: { [UUID]: "a", item: 1 } };
  expect(await extract(data, "item")).toEqual(expected);
  expect(await extract(data, root + "(item)")).toEqual(expected);
  expect(await extract(data[root], "core-model-1-4:item")).toEqual(expected[root]);
});

test("extracts real ONF arrays without retaining unrelated layers", async () => {
  const pac = "air-interface-2-0:air-interface-pac";
  const result = await extract(cc, `${LOGICAL_TERMINATION_POINT}/${LAYER_PROTOCOL}/${pac}`);
  const ports = result[LOGICAL_TERMINATION_POINT];
  expect(ports.length).toBeGreaterThan(0);
  expect(ports.length).toBeLessThan(cc[LOGICAL_TERMINATION_POINT].length);
  for (const port of ports) {
    expect(port[UUID]).toBeDefined();
    for (const layer of port[LAYER_PROTOCOL]) {
      expect(layer[LOCAL_ID]).toBeDefined();
      expect(layer[pac]).toBeDefined();
    }
  }
});

test("both ONF destinations reference the extractor", () => {
  expect(filters.map(p => p["parameter-name"]).sort()).toEqual(["mycom-output-format", "netexplorer-output-format"]);
  expect(parameters.parameter.find(p => p["parameter-name"] === "extractionFunctionName").value).toBe("p1ExtractData");
});

test.each(filters)("checks $parameter-name against the existing formatter projection", async profile => {
  const data = { ...cc, "batch-timestamp": "2026-12-29T00:00:00Z" };
  const before = JSON.stringify(data);
  const actual = await extract(data, profile.value);
  const previous = applyFieldsFilter(data, profile.value);
  expect(actual).toEqual({ ...previous, [UUID]: cc[UUID], [LOCAL_ID]: cc[LOCAL_ID] });
  expect(actual.equipment).not.toBe(data.equipment);
  expect(JSON.stringify(data)).toBe(before);
});
