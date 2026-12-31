const onfAdapter = require("../infra/onf/onfAdapter");

function getLayerProtocol(ltp, attrs) {
  return (((ltp || {})[attrs.LOGICAL_TERMINATION_POINT.LAYER_PROTOCOL]) || [])[0] || {};
}

async function readEsAddress(configFile, esClientUuid) {
  const attrs = onfAdapter.getOnfAttributes();

  if (!esClientUuid) {
    throw new Error("es-client-uuid could not be resolved");
  }

  const esLtp = await onfAdapter.getLogicalTerminationPointAsync(
    esClientUuid,
    configFile
  );
  if (!esLtp) {
    throw new Error("es-client LTP could not be found in config-file");
  }

  const httpUuid = (esLtp[attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP] || [])[0];
  if (!httpUuid) {
    throw new Error("http-client-uuid could not be resolved");
  }

  const httpLtp = await onfAdapter.getLogicalTerminationPointAsync(httpUuid, configFile);
  if (!httpLtp) {
    throw new Error("http-client LTP could not be found in config-file");
  }

  const tcpUuid = (httpLtp[attrs.LOGICAL_TERMINATION_POINT.SERVER_LTP] || [])[0];
  if (!tcpUuid) {
    throw new Error("tcp-client-uuid could not be resolved");
  }

  const tcpLtp = await onfAdapter.getLogicalTerminationPointAsync(tcpUuid, configFile);
  if (!tcpLtp) {
    throw new Error("tcp-client LTP could not be found in config-file");
  }

  const remoteAddress = await onfAdapter.getRemoteAddressAsync(tcpUuid, configFile);
  const remotePort = await onfAdapter.getRemotePortAsync(tcpUuid, configFile);
  const remoteProtocol = await onfAdapter.getRemoteProtocolAsync(tcpUuid, configFile);

  if (!remoteProtocol || !remoteAddress || remotePort === undefined || remotePort === null) {
    throw new Error("url could not be resolved");
  }

  const esPac =
    getLayerProtocol(esLtp, attrs)[attrs.LAYER_PROTOCOL.ES_CLIENT_INTERFACE_PAC] || {};
  const esCfg = esPac[attrs.ES_CLIENT.CONFIGURATION] || {};
  const esStatus = esPac["elasticsearch-client-interface-status"] || {};

  const indexAlias = esCfg[attrs.ES_CLIENT.INDEX_ALIAS];
  if (!indexAlias) {
    throw new Error("index-alias could not be resolved");
  }

  const apiKey = ((esCfg[attrs.ES_CLIENT.AUTH] || {})[attrs.ES_CLIENT.API_KEY]);
  if (apiKey === undefined || apiKey === null) {
    throw new Error("api-key could not be resolved");
  }

  //TODO: check if service-records-policy is needed for DPMDP because its not specified in the \spec\DevicePerformanceManagementDataProcessor+config.json and database/config.json files.
  /* const serviceRecordsPolicy = esCfg["service-records-policy"];
  if (!serviceRecordsPolicy) {
    throw new Error("service-records-policy could not be resolved");
  } */

  const operationalState = esStatus[attrs.OPERATION_CLIENT.OPERATIONAL_STATE];
  if (!operationalState) {
    throw new Error("operational-state could not be resolved");
  }

  const lifeCycleState = esStatus[attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE];
  if (!lifeCycleState) {
    throw new Error("life-cycle-state could not be resolved");
  }

  return {
    [attrs.GLOBAL_CLASS.UUID]: esClientUuid,
    url:
      String(remoteProtocol).toLowerCase() +
      "://" +
      onfAdapter.remoteAddressToHost(remoteAddress) +
      ":" +
      remotePort,
    [attrs.ES_CLIENT.INDEX_ALIAS]: indexAlias,
    [attrs.ES_CLIENT.API_KEY]: apiKey,
    //TODO: check if service-records-policy is needed for DPMDP because its not specified in the \spec\DevicePerformanceManagementDataProcessor+config.json and database/config.json files.
    /* "service-records-policy": serviceRecordsPolicy, */
    [attrs.OPERATION_CLIENT.OPERATIONAL_STATE]: operationalState,
    [attrs.OPERATION_CLIENT.LIFE_CYCLE_STATE]: lifeCycleState
  };
}

const resolveClient = require("../genericFunctions/p1InitKafka/resolveClient");

function readKafkaAddress(configFile, uuid) {
  const attrs = onfAdapter.getOnfAttributes();
  return resolveClient(configFile, uuid, attrs);
}

module.exports = { readEsAddress, readKafkaAddress };
