const ERRORS = require("./ErrorsEnum");
const resolveClient = require("./resolveClient");

const sslFields = new Set(["securityProtocol", "sslCaLocation", "sslCertificateLocation", "sslKeyLocation"]);

function settings(parameters) {
  const switches = new Map();
  const tls = {};
  const invalid = () => { throw new Error(ERRORS.PARAMETERS_INVALID); };
  for (const param of parameters.parameter || []) {
    if (!param || typeof param !== "object") invalid();
    const name = param["parameter-name"];
    if (param.purpose === "kafkaTopicSwitch") {
      const match = /^(apt|mycom|netexplorer|pmDataQuality)Topic(?:Switch)?$/.exec(name);
      const value = param.value;
      if (!match || !["active", "inactive"].includes(value)) invalid();
      const provider = match[1] + "Provider";
      if (switches.has(provider) && switches.get(provider) !== value) invalid();
      switches.set(provider, value);
    }
    if (param.purpose === "kafkaClientSsl" && sslFields.has(name)) {
      if (typeof param.value !== "string" || !param.value.trim()) invalid();
      tls[name] = param.value.trim();
    }
  }
  if (!tls.securityProtocol && Object.keys(tls).length) invalid();
  if (tls.securityProtocol) {
    tls.securityProtocol = tls.securityProtocol.toLowerCase();
    if (tls.securityProtocol === "plaintext") return { switches, tls: { securityProtocol: "plaintext" } };
    if (tls.securityProtocol !== "ssl") invalid();
  }
  return { switches, tls };
}

async function nativeConnect(options, consumer, sessions) {
  const { Kafka } = require("@confluentinc/kafka-javascript").KafkaJS;
  const config = { "client.id": options.clientId, "bootstrap.servers": options.brokers.join(",") };
  if (options.securityProtocol) config["security.protocol"] = options.securityProtocol;
  if (options.sslCaLocation) config["ssl.ca.location"] = options.sslCaLocation;
  if (options.sslCertificateLocation) config["ssl.certificate.location"] = options.sslCertificateLocation;
  if (options.sslKeyLocation) config["ssl.key.location"] = options.sslKeyLocation;
  const kafka = new Kafka(config);
  const session = consumer ? kafka.consumer({ "group.id": options.groupId }) : kafka.producer();
  sessions.push(session);
  await session.connect();
}

async function initialize(request, adapters, sessions) {
  if (!request || typeof request !== "object") {
    throw new Error(ERRORS.GENERAL_PROCESSING_ERROR);
  }

  const { parameters, logger } = request;
  const configFile = request.configFile ?? request["config-file"];

  if (parameters === undefined || parameters === null) {
    throw new Error(ERRORS.PARAMETERS_MISSING);
  }
  if (typeof parameters !== "object" || Array.isArray(parameters)) {
    throw new Error(ERRORS.PARAMETERS_INVALID);
  }
  if (configFile === undefined || configFile === null) {
    throw new Error(ERRORS.CONFIG_FILE_MISSING);
  }
  if (typeof configFile !== "object" || Array.isArray(configFile)) {
    throw new Error(ERRORS.CONFIG_FILE_INVALID);
  }

  if ("is-active" in parameters && parameters["is-active"] !== true) return { kafkaConnectionList: [] };
  if (parameters.parameter != null && !Array.isArray(parameters.parameter)) throw new Error(ERRORS.PARAMETERS_INVALID);
  const { switches, tls } = settings(parameters);
  const clients = adapters.getParamsByPurpose
    ? adapters.getParamsByPurpose(parameters, "p1InitKafka", "kafkaClient")
    : (parameters.parameter || []).filter(p => p.purpose === "kafkaClient");
  const kafkaConnectionList = [];
  for (const param of clients) {
    const parameterName = param["parameter-name"];
    if (switches.get(parameterName) === "inactive") continue;
    if (Object.values(tls).some(value => value.startsWith("<path>")) ||
        Boolean(tls.sslKeyLocation) !== Boolean(tls.sslCertificateLocation)) {
      throw new Error(ERRORS.PARAMETERS_INVALID);
    }
    let client;
    try {
      client = await (adapters.readKafkaAddress || resolveClient)(configFile, param.value);
    } catch {
      throw new Error(ERRORS.KAFKA_ADDRESS_COULD_NOT_BE_RESOLVED);
    }
    const { clientId, groupId, auth, brokerList, topicName, type } = client;
    const consumer = type === "consumer";
    if (type && !consumer && !["provider", "producer"].includes(type)) {
      throw new Error(ERRORS.KAFKA_SESSION_INITIALIZATION_FAILED);
    }
    const options = { clientId, brokers: brokerList, logger, auth, ...tls };
    if (consumer) options.groupId = groupId;
    const connect = consumer ? adapters.connectConsumer : adapters.connectProducer;
    try {
      const connected = connect ? await connect(options) : await nativeConnect(options, consumer, sessions);
      if (connected === false) throw new Error();
    } catch {
      throw new Error(consumer ? ERRORS.CONSUMER_CONNECTION_TO_KAFKA_FAILED : ERRORS.PRODUCER_CONNECTION_TO_KAFKA_FAILED);
    }
    kafkaConnectionList.push({ parameterName, kafkaClientUuid: param.value, clientId, groupId,
      auth, brokerList, topicName, type, ...tls });
  }
  return { kafkaConnectionList };
}

function createInitializer(adapters = {}) {
  const sessions = new Set();
  async function disconnect() {
    const active = [...sessions];
    sessions.clear();
    await Promise.all(active.map(session => session.disconnect()));
  }
  async function run(request) {
    const pending = [];
    try {
      const result = await initialize(request, adapters, pending);
      for (const session of pending) sessions.add(session);
      return result;
    } catch (error) {
      await Promise.allSettled(pending.map(session => session.disconnect()));
      if (ERRORS.knownErrors.has(error.message)) throw error;
      throw new Error(ERRORS.GENERAL_PROCESSING_ERROR);
    }
  }
  return { run, disconnect };
}

module.exports = { createInitializer, ...createInitializer() };
