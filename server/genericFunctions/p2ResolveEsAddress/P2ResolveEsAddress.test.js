const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const { run } = require("./P2ResolveEsAddress");
const spec = require("../../../spec/DevicePerformanceManagementDataProcessor+config.json");

function fixture() {
  const configFile = JSON.parse(JSON.stringify(spec));
  const ltps = configFile["core-model-1-4:control-construct"][attrs.CONTROL_CONSTRUCT.LOGICAL_TERMINATION_POINT];
  const es = ltps.find(item => item[attrs.GLOBAL_CLASS.UUID].endsWith("-es-c-es-1-0-0-007"));
  const server = item => ltps.find(other => other[attrs.GLOBAL_CLASS.UUID] === item[attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP][0]);
  const http = server(es);
  const tcp = server(http);
  const remote = tcp[attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL][0][attrs.LAYER_PROTOCOL.TCP_CLIENT_INTERFACE_PAC][attrs.TCP_CLIENT.CONFIGURATION];
  const pac = es[attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL][0][attrs.LAYER_PROTOCOL.ES_CLIENT_INTERFACE_PAC];
  const config = pac[attrs.ES_CLIENT.CONFIGURATION];
  const status = pac["elasticsearch-client-interface-status"];
  const entry = { "parameter-name": "mwdiEsClient", value: es[attrs.GLOBAL_CLASS.UUID] };
  const request = { parameters: { parameter: [entry] }, configFile, esName: "mwdiEsClient" };
  return { request, entry, es, http, remote, config, status };
}

test("resolves the v1.2 ES to HTTP to TCP chain", async () => {
  const { request, config, status } = fixture();
  await expect(run(request)).resolves.toEqual({ esAddress: {
    url: "http://127.0.0.1:3015", [attrs.ES_CLIENT.INDEX_ALIAS]: "7", [attrs.ES_CLIENT.API_KEY]: config[attrs.ES_CLIENT.AUTH][attrs.ES_CLIENT.API_KEY],
    [attrs.OPERATION_CLIENT.OPERATIONAL_STATE]: status[attrs.OPERATION_CLIENT.OPERATIONAL_STATE], [attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE]: status[attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE]
  } });
});

test("supports HTTPS domains and optional policy", async () => {
  const { request, remote, config } = fixture();
  remote[attrs.TCP_CLIENT.REMOTE_PROTOCOL] = "tcp-client-interface-1-0:PROTOCOL_TYPE_HTTPS";
  remote[attrs.TCP_CLIENT.REMOTE_ADDRESS] = { [attrs.TCP_CLIENT.DOMAIN_NAME]: "es.example.org" };
  config["service-records-policy"] = { retention: 7 };
  expect((await run(request)).esAddress).toMatchObject({
    url: "https://es.example.org:3015", "service-records-policy": { retention: 7 }
  });
});

test.each([
  ["request", "esName", "missing", "es-name not found in parameters"],
  ["entry", "value", null, "es-client-uuid could not be resolved"],
  ["entry", "value", "missing", "es-client LTP could not be found in config-file"],
  ["es", attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP, [], "http-client-uuid could not be resolved"],
  ["es", attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP, ["missing"], "http-client LTP could not be found in config-file"],
  ["http", attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP, [], "tcp-client-uuid could not be resolved"],
  ["http", attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP, ["missing"], "tcp-client LTP could not be found in config-file"],
  ["remote", attrs.TCP_CLIENT.REMOTE_ADDRESS, {}, "url could not be resolved"],
  ["remote", attrs.TCP_CLIENT.REMOTE_PORT, true, "url could not be resolved"],
  ["remote", attrs.TCP_CLIENT.REMOTE_PORT, 65536, "url could not be resolved"],
  ["remote", attrs.TCP_CLIENT.REMOTE_ADDRESS, { [attrs.TCP_CLIENT.DOMAIN_NAME]: "host/path" }, "url could not be resolved"],
  ["config", "service-records-policy", "legacy", "unknown error occurred"],
  ["config", attrs.ES_CLIENT.AUTH, {}, "api-key could not be resolved"],
  ["config", attrs.ES_CLIENT.INDEX_ALIAS, "", "index-alias could not be resolved"],
  ["status", attrs.OPERATION_CLIENT.OPERATIONAL_STATE, null, "operational-state could not be resolved"],
  ["status", attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE, null, "life-cycle-state could not be resolved"],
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
  remote[attrs.TCP_CLIENT.REMOTE_PORT] = 9200;
  const { esAddress } = await run(request);
  expect(esAddress.url).toBe("http://127.0.0.1:9200");
  const response = await fetch(esAddress.url, { redirect: "error" });
  expect(response.headers.get("x-elastic-product")).toBe("Elasticsearch");
  expect(response.ok).toBe(true);
});
