const { run } = require("./P2ResolveEsAddress");
const spec = require("../../../spec/DevicePerformanceManagementDataProcessor+config.json");

function fixture() {
  const configFile = JSON.parse(JSON.stringify(spec));
  const ltps = configFile["core-model-1-4:control-construct"]["logical-termination-point"];
  const es = ltps.find(item => item.uuid.endsWith("-es-c-es-1-0-0-007"));
  const server = item => ltps.find(other => other.uuid === item["server-ltp"][0]);
  const http = server(es);
  const tcp = server(http);
  const remote = tcp["layer-protocol"][0]["tcp-client-interface-1-0:tcp-client-interface-pac"]["tcp-client-interface-configuration"];
  const pac = es["layer-protocol"][0]["elasticsearch-client-interface-1-0:elasticsearch-client-interface-pac"];
  const config = pac["elasticsearch-client-interface-configuration"];
  const status = pac["elasticsearch-client-interface-status"];
  const entry = { "parameter-name": "mwdiEsClient", value: es.uuid };
  const request = { parameters: { parameter: [entry] }, configFile, esName: "mwdiEsClient" };
  return { request, entry, es, http, remote, config, status };
}

test("resolves the v1.2 ES to HTTP to TCP chain", async () => {
  const { request, config, status } = fixture();
  await expect(run(request)).resolves.toEqual({ esAddress: {
    url: "http://127.0.0.1:3015", "index-alias": "7", "api-key": config.auth["api-key"],
    "operational-state": status["operational-state"], "life-cycle-state": status["life-cycle-state"]
  } });
});

test("supports HTTPS domains and optional policy", async () => {
  const { request, remote, config } = fixture();
  remote["remote-protocol"] = "tcp-client-interface-1-0:PROTOCOL_TYPE_HTTPS";
  remote["remote-address"] = { "domain-name": "es.example.org" };
  config["service-records-policy"] = { retention: 7 };
  expect((await run(request)).esAddress).toMatchObject({
    url: "https://es.example.org:3015", "service-records-policy": { retention: 7 }
  });
});

test.each([
  ["request", "esName", "missing", "es-name not found in parameters"],
  ["entry", "value", null, "es-client-uuid could not be resolved"],
  ["entry", "value", "missing", "es-client LTP could not be found in config-file"],
  ["es", "server-ltp", [], "http-client-uuid could not be resolved"],
  ["es", "server-ltp", ["missing"], "http-client LTP could not be found in config-file"],
  ["http", "server-ltp", [], "tcp-client-uuid could not be resolved"],
  ["http", "server-ltp", ["missing"], "tcp-client LTP could not be found in config-file"],
  ["remote", "remote-address", {}, "url could not be resolved"],
  ["remote", "remote-port", true, "url could not be resolved"],
  ["remote", "remote-port", 65536, "url could not be resolved"],
  ["remote", "remote-address", { "domain-name": "host/path" }, "url could not be resolved"],
  ["config", "service-records-policy", "legacy", "unknown error occurred"],
  ["config", "auth", {}, "api-key could not be resolved"],
  ["config", "index-alias", "", "index-alias could not be resolved"],
  ["status", "operational-state", null, "operational-state could not be resolved"],
  ["status", "life-cycle-state", null, "life-cycle-state could not be resolved"],
  ["request", "configFile", null, "unknown error occurred"]
])("%s.%s produces the specified error %s", async (object, key, value, message) => {
  const data = fixture();
  data[object][key] = value;
  await expect(run(data.request)).rejects.toEqual(new Error(message));
});

(process.env.DPMDP_LOCAL_ES_TEST === "1" ? test : test.skip)("reads local Docker Elasticsearch", async () => {
  const { request, remote } = fixture();
  const { loadFunctionParameters } = require("../../utils/functionTree");
  request.parameters = loadFunctionParameters(request.configFile, "p2ResolveEsAddress");
  remote["remote-port"] = 9200;
  const { esAddress } = await run(request);
  expect(esAddress.url).toBe("http://127.0.0.1:9200");
  const response = await fetch(esAddress.url, { redirect: "error" });
  expect(response.headers.get("x-elastic-product")).toBe("Elasticsearch");
  expect(response.ok).toBe(true);
});
