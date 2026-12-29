function required(value, field, allowEmpty = false) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) {
    throw new Error(field + " could not be resolved");
  }
  return value;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function run(request) {
  const { parameters, configFile, esName } = request || {};
  if (!isObject(parameters) || !isObject(configFile) || typeof esName !== "string" || !esName.trim()) {
    throw new Error("unknown error occurred");
  }
  const list = parameters.parameter;
  const entry = Array.isArray(list) && list.find(item => item?.["parameter-name"] === esName);
  if (!entry) throw new Error("es-name not found in parameters");

  const construct = configFile["core-model-1-4:control-construct"] || configFile;
  const ltps = construct["logical-termination-point"];
  function client(kind, uuid) {
    required(uuid, kind + "-client-uuid");
    const ltp = Array.isArray(ltps) && ltps.find(item => item?.uuid === uuid);
    if (!ltp) throw new Error(kind + "-client LTP could not be found in config-file");
    return ltp;
  }

  const es = client("es", entry.value);
  const http = client("http", es["server-ltp"]?.[0]);
  const tcp = client("tcp", http["server-ltp"]?.[0]);
  const remote = tcp["layer-protocol"]?.[0]?.["tcp-client-interface-1-0:tcp-client-interface-pac"]
    ?.["tcp-client-interface-configuration"];
  const address = remote?.["remote-address"];
  const host = address?.["domain-name"] || address?.["ip-address"]?.["ipv-4-address"];
  const rawPort = remote?.["remote-port"];
  const port = typeof rawPort === "number" || (typeof rawPort === "string" && /^\d+$/.test(rawPort))
    ? Number(rawPort) : NaN;
  const protocol = required(remote?.["remote-protocol"], "url")
    .replace(/^.*:PROTOCOL_TYPE_/, "").toLowerCase();
  if (typeof host !== "string" || !/^[a-z0-9._-]+$/i.test(host) ||
      !["http", "https"].includes(protocol) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("url could not be resolved");
  }

  const pac = es["layer-protocol"]?.[0]?.["elasticsearch-client-interface-1-0:elasticsearch-client-interface-pac"];
  const config = pac?.["elasticsearch-client-interface-configuration"];
  const status = pac?.["elasticsearch-client-interface-status"];
  const esAddress = {
    url: protocol + "://" + required(host, "url") + ":" + port,
    "api-key": required(config?.auth?.["api-key"], "api-key", true),
    "index-alias": required(config?.["index-alias"], "index-alias"),
    "operational-state": required(status?.["operational-state"], "operational-state"),
    "life-cycle-state": required(status?.["life-cycle-state"], "life-cycle-state")
  };
  if (config["service-records-policy"] != null) {
    if (!isObject(config["service-records-policy"])) throw new Error("unknown error occurred");
    esAddress["service-records-policy"] = config["service-records-policy"];
  }
  return { esAddress };
}

module.exports = { run };
