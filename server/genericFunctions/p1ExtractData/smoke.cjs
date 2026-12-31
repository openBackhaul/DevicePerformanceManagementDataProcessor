const assert = require("node:assert/strict");
const {
  GLOBAL_CLASS: { UUID },
  LOCAL_CLASS: { LOCAL_ID }
} = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const { run } = require(".");
async function smoke() {
  const data = { [UUID]: "device", ports: [{ [LOCAL_ID]: "1", status: { up: false }, extra: 1 }] };
  const output = await run({ "data-structure": data, "fields-filter-string": "ports/status" });
  const result = output["filtered-data-structure"];
  assert.deepEqual(result, { [UUID]: "device", ports: [{ [LOCAL_ID]: "1", status: { up: false } }] });
  result.ports[0].status.up = true;
  assert.equal(data.ports[0].status.up, false);
  assert.equal(await run({ dataStructure: data, fieldsFilterString: "ports(" }), "fieldsFilterString invalid");
}
smoke().catch(error => { console.error(error); process.exitCode = 1; });
