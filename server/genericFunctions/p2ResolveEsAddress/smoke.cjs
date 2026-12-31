const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const assert = require("node:assert/strict");
const { run } = require(".");
const request = {
  esName: "mwdiEsClient",
  parameters: { parameter: [{ "parameter-name": "mwdiEsClient", value: "es" }] },
  configFile: { [attrs.CONTROL_CONSTRUCT.LOGICAL_TERMINATION_POINT]: [
    { [attrs.GLOBAL_CLASS.UUID]: "es", [attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP]: ["http"], [attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL]: [{
      [attrs.LAYER_PROTOCOL.ES_CLIENT_INTERFACE_PAC]: {
        [attrs.ES_CLIENT.CONFIGURATION]: { [attrs.ES_CLIENT.AUTH]: { [attrs.ES_CLIENT.API_KEY]: "" }, [attrs.ES_CLIENT.INDEX_ALIAS]: "mwdi" },
        "elasticsearch-client-interface-status": { [attrs.OPERATION_CLIENT.OPERATIONAL_STATE]: "up", [attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE]: "active" }
      }
    }] },
    { [attrs.GLOBAL_CLASS.UUID]: "http", [attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP]: ["tcp"] },
    { [attrs.GLOBAL_CLASS.UUID]: "tcp", [attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL]: [{
      [attrs.LAYER_PROTOCOL.TCP_CLIENT_INTERFACE_PAC]: {
        [attrs.TCP_CLIENT.CONFIGURATION]: {
          [attrs.TCP_CLIENT.REMOTE_ADDRESS]: { [attrs.TCP_CLIENT.DOMAIN_NAME]: "es.example.org" }, [attrs.TCP_CLIENT.REMOTE_PORT]: 9200, [attrs.TCP_CLIENT.REMOTE_PROTOCOL]: "https"
        }
      }
    }] }
  ] }
};

async function check() {
  const { esAddress } = await run(request);
  assert.equal(esAddress.url, "https://es.example.org:9200");
  assert.equal(esAddress[attrs.ES_CLIENT.INDEX_ALIAS], "mwdi");
  await assert.rejects(run({ ...request, esName: "missing" }), /es-name not found in parameters/);
}
check().catch(error => { console.error(error); process.exitCode = 1; });
