const assert = require("node:assert/strict");
const { run } = require(".");
const request = {
  esName: "mwdiEsClient",
  parameters: { parameter: [{ "parameter-name": "mwdiEsClient", value: "es" }] },
  configFile: { "logical-termination-point": [
    { uuid: "es", "server-ltp": ["http"], "layer-protocol": [{
      "elasticsearch-client-interface-1-0:elasticsearch-client-interface-pac": {
        "elasticsearch-client-interface-configuration": { auth: { "api-key": "" }, "index-alias": "mwdi" },
        "elasticsearch-client-interface-status": { "operational-state": "up", "life-cycle-state": "active" }
      }
    }] },
    { uuid: "http", "server-ltp": ["tcp"] },
    { uuid: "tcp", "layer-protocol": [{
      "tcp-client-interface-1-0:tcp-client-interface-pac": {
        "tcp-client-interface-configuration": {
          "remote-address": { "domain-name": "es.example.org" }, "remote-port": 9200, "remote-protocol": "https"
        }
      }
    }] }
  ] }
};

async function check() {
  const { esAddress } = await run(request);
  assert.equal(esAddress.url, "https://es.example.org:9200");
  assert.equal(esAddress["index-alias"], "mwdi");
  await assert.rejects(run({ ...request, esName: "missing" }), /es-name not found in parameters/);
}
check().catch(error => { console.error(error); process.exitCode = 1; });
