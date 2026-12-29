const onfAttributes = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");

// Follow Kafka -> HTTP -> TCP using the first server LTP at each layer.
module.exports = function resolveClient(configFile, uuid, attrs = onfAttributes) {
  const { CONTROL_CONSTRUCT, GLOBAL_CLASS, LOGICAL_TERMINATION_POINT: LTP,
    LAYER_PROTOCOL, KAFKA_CLIENT, TCP_CLIENT } = attrs;
  // The wrapper and Kafka type keys are not defined in OnfAttributes 2.1.2-f.
  const root = configFile["core-model-1-4:control-construct"] || configFile;
  const ltps = root[CONTROL_CONSTRUCT.LOGICAL_TERMINATION_POINT];
  const lookup = id => id && ltps.find(item => item[GLOBAL_CLASS.UUID] === id);
  const kafka = lookup(uuid);
  const http = lookup(kafka?.[LTP.SERVER_LTP]?.[0]);
  const tcp = lookup(http?.[LTP.SERVER_LTP]?.[0]);
  const config = kafka?.[LTP.LAYER_PROTOCOL]?.[0]?.[LAYER_PROTOCOL.KAFKA_CLIENT_INTERFACE_PAC]
    ?.[KAFKA_CLIENT.CONFIGURATION];
  const remote = tcp?.[LTP.LAYER_PROTOCOL]?.[0]?.[LAYER_PROTOCOL.TCP_CLIENT_INTERFACE_PAC]
    ?.[TCP_CLIENT.CONFIGURATION];
  const address = remote?.[TCP_CLIENT.REMOTE_ADDRESS];
  const host = address?.[TCP_CLIENT.DOMAIN_NAME] || address?.[TCP_CLIENT.IP_ADDRESS]?.[TCP_CLIENT.IPV_4_ADDRESS];
  const port = Number(remote?.[TCP_CLIENT.REMOTE_PORT]);
  if (!config || !host || !/^[a-z0-9._-]+$/i.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Kafka address could not be resolved");
  }
  return {
    uuid, clientId: config[KAFKA_CLIENT.CLIENT_ID] || "dpmdp-client",
    groupId: config[KAFKA_CLIENT.GROUP_ID] || "dpmdp-group", topicName: config[KAFKA_CLIENT.TOPIC_NAME] || "",
    type: config["client-type"] || config.type || "provider",
    auth: config[KAFKA_CLIENT.AUTH] || {}, brokerList: [host + ":" + port]
  };
};
