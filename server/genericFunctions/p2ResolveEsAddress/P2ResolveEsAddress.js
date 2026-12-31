const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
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
  const ltps = construct[attrs.CONTROL_CONSTRUCT.LOGICAL_TERMINATION_POINT];
  function client(kind, uuid) {
    required(uuid, kind + "-client-uuid");
    const ltp = Array.isArray(ltps) && ltps.find(item => item?.[attrs.GLOBAL_CLASS.UUID] === uuid);
    if (!ltp) throw new Error(kind + "-client LTP could not be found in config-file");
    return ltp;
  }

  const es = client("es", entry.value);
  const http = client("http", es[attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP]?.[0]);
  const tcp = client("tcp", http[attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP]?.[0]);
  const remote = tcp[attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL]?.[0]?.[attrs.LAYER_PROTOCOL.TCP_CLIENT_INTERFACE_PAC]
    ?.[attrs.TCP_CLIENT.CONFIGURATION];
  const address = remote?.[attrs.TCP_CLIENT.REMOTE_ADDRESS];
  const host = address?.[attrs.TCP_CLIENT.DOMAIN_NAME] || address?.[attrs.TCP_CLIENT.IP_ADDRESS]?.[attrs.TCP_CLIENT.IPV_4_ADDRESS];
  const rawPort = remote?.[attrs.TCP_CLIENT.REMOTE_PORT];
  const port = typeof rawPort === "number" || (typeof rawPort === "string" && /^\d+$/.test(rawPort))
    ? Number(rawPort) : NaN;
  const protocol = required(remote?.[attrs.TCP_CLIENT.REMOTE_PROTOCOL], "url")
    .replace(/^.*:PROTOCOL_TYPE_/, "").toLowerCase();
  if (typeof host !== "string" || !/^[a-z0-9._-]+$/i.test(host) ||
      !["http", "https"].includes(protocol) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("url could not be resolved");
  }

  const pac = es[attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL]?.[0]?.[attrs.LAYER_PROTOCOL.ES_CLIENT_INTERFACE_PAC];
  const config = pac?.[attrs.ES_CLIENT.CONFIGURATION];
  const status = pac?.["elasticsearch-client-interface-status"];
  const esAddress = {
    url: protocol + "://" + required(host, "url") + ":" + port,
    [attrs.ES_CLIENT.API_KEY]: required(config?.[attrs.ES_CLIENT.AUTH]?.[attrs.ES_CLIENT.API_KEY], attrs.ES_CLIENT.API_KEY, true),
    [attrs.ES_CLIENT.INDEX_ALIAS]: required(config?.[attrs.ES_CLIENT.INDEX_ALIAS], attrs.ES_CLIENT.INDEX_ALIAS),
    [attrs.OPERATION_CLIENT.OPERATIONAL_STATE]: required(status?.[attrs.OPERATION_CLIENT.OPERATIONAL_STATE], attrs.OPERATION_CLIENT.OPERATIONAL_STATE),
    [attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE]: required(status?.[attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE], attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE)
  };
  if (config["service-records-policy"] != null) {
    if (!isObject(config["service-records-policy"])) throw new Error("unknown error occurred");
    esAddress["service-records-policy"] = config["service-records-policy"];
  }
  return { esAddress };
}

module.exports = { run };
