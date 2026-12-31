const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
jest.mock('../../infra/elasticSearch/storageOptimization', () => ({ prepareStorage: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../runtime/kafka/kafkaPayloadCleanupWorker', () => ({ start: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../../utils/config", () => ({ loadRuntimeConfig: jest.fn() }));
const { loadFunctionParameters, findFunctionNode } = require("../../utils/functionTree");
const { acquireLock } = require("../../infra/redis/redisLock");
jest.mock("../../infra/redis/redisLock", () => ({
  acquireLock: jest.fn().mockRejectedValue(new Error("stop cleanup loop")),
  renewLock: jest.fn(),
  releaseLock: jest.fn()
}));
jest.mock("../../utils/retry", () => ({ sleep: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../../core/appState", () => ({
  AppState: jest.fn(() => ({ lastReplicaTime: null }))
}));
jest.mock("../../core/gracefulShutdown", () => ({ registerGracefulShutdown: jest.fn() }));
jest.mock("../../core/monitoringServer", () => ({ startMonitoringServer: jest.fn() }));
jest.mock("../../core/performanceMetrics", () => ({ configure: jest.fn() }));
jest.mock("../../infra/elasticSearch/esBootstrap.js", () => ({
  ensureIndicesAndMappings: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../core/replicaStateStore.js", () => ({
  loadLastReplicaTime: jest.fn().mockResolvedValue("2026-09-01T00:00:00Z")
}));
jest.mock("../../genericFunctions/p1LoadParameters/P1LoadParameters", () => ({ run: jest.fn() }));
jest.mock("../../genericFunctions/p1InitKafka/P1InitKafka", () => ({ run: jest.fn() }));
jest.mock("../p1StreamPmData/p1MaintainDs/P1MaintainDs", () => ({ run: jest.fn() }));
jest.mock("./p2ProcessDevice/P2ProcessDevice", () => ({ run: jest.fn() }));
jest.mock("../../runtime/replica/replicaLeaderLoop", () => ({
  startReplicaLeaderLoop: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../runtime/processing/processingWorkerPoolRedis", () => ({
  startProcessingWorkerPoolRedis: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../runtime/kafka/kafkaOutboundWorker", () => ({
  startKafkaOutboundWorkerPool: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../runtime/processing/retryWorker", () => ({
  startRetryWorkerPool: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../service/LoggingService.js", () => ({
  getLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() })
}));

const { loadRuntimeConfig } = require("../../utils/config");
const p1LoadParameters = require("../../genericFunctions/p1LoadParameters/P1LoadParameters");
const p1InitKafka = require("../../genericFunctions/p1InitKafka/P1InitKafka");
const { startMonitoringServer } = require("../../core/monitoringServer");
const { startReplicaLeaderLoop } = require("../../runtime/replica/replicaLeaderLoop");
const { startProcessingWorkerPoolRedis } = require("../../runtime/processing/processingWorkerPoolRedis");
const { startKafkaOutboundWorkerPool } = require("../../runtime/kafka/kafkaOutboundWorker");
const { run, _internal } = require("./P2StreamPmData");

describe("P2StreamPmData common runtime integration", () => {
  let parameters;
  function connection(parameterName) {
    const client = findFunctionNode(parameters, "p1InitKafka").parameter
      .find(p => p["parameter-name"] === parameterName);
    return { parameterName, kafkaClientUuid: client.value, topicName: "topic-a" };
  }
  const configFile = require("../../../spec/DevicePerformanceManagementDataProcessor+config.json");
  beforeEach(() => {
    jest.clearAllMocks();
    _internal.resetInitializationForTest();
    loadRuntimeConfig.mockReturnValue({
      monitoring: { enabled: true },
      redis: {},
      service: {
        concurrency: 2,
        maxProcessingConcurrency: 8,
        processingReadCount: 6
      }
    });
    parameters = loadFunctionParameters(configFile, "p2StreamPmData");
    p1LoadParameters.run.mockResolvedValue({ parameters, configFile });
    p1InitKafka.run.mockResolvedValue({ kafkaConnectionList: ["aptProvider", "mycomProvider", "netexplorerProvider"].map(connection) });
  });

  test.each([[[], ""], [["mycomProvider"], "MYCOM"], [["pmDataQualityProvider"], "PMDATAQUALITY"]])(
    "only queues device formats with enabled destinations %p", async (providers, expected) => {
      p1InitKafka.run.mockResolvedValueOnce({
        kafkaConnectionList: providers.map(connection)
      });
      await run();
      expect(startProcessingWorkerPoolRedis.mock.calls[0][0].kafkaConsumerTypes).toBe(expected);
    }
  );

  test("inactive stream starts no services and can be activated on a later embed", async () => {
    parameters["is-active"] = false;
    await expect(run()).resolves.toBeUndefined();
    expect(startMonitoringServer).not.toHaveBeenCalled();
    expect(p1InitKafka.run).not.toHaveBeenCalled();
    expect(startProcessingWorkerPoolRedis).not.toHaveBeenCalled();
    parameters["is-active"] = true;
    await run();
    expect(startProcessingWorkerPoolRedis).toHaveBeenCalledTimes(1);
  });

  test.each(["p1LoadParameters", "p2ResolveEsAddress", "p1InitKafka", "p1ListUpdatedCcs",
    "p3ProcessDevice", "p1TransmittingKafka"])("blocks startup when %s is disabled", async name => {
    findFunctionNode(parameters, name)["is-active"] = false;
    await expect(run()).rejects.toThrow("Parameters missing or invalid");
    expect(startMonitoringServer).not.toHaveBeenCalled();
    expect(p1InitKafka.run).not.toHaveBeenCalled();
    expect(startProcessingWorkerPoolRedis).not.toHaveBeenCalled();
  });

  test("the supplied inactive maintenance profile never acquires the cleanup lock", async () => {
    await run();
    expect(acquireLock).not.toHaveBeenCalled();
    expect(startProcessingWorkerPoolRedis).toHaveBeenCalledTimes(1);
  });

  test("active maintenance schedules its loop", async () => {
    findFunctionNode(parameters, "p1MaintainDs")["is-active"] = true;
    await run();
    expect(acquireLock).toHaveBeenCalledTimes(1);
  });

  test("rejects a missing Elasticsearch resolver profile before starting workers", async () => {
    parameters["sub-function"] = parameters["sub-function"].filter(
      node => node["function-name"] !== "p2ResolveEsAddress"
    );
    await expect(run()).rejects.toThrow("Parameters missing or invalid");
    expect(startReplicaLeaderLoop).not.toHaveBeenCalled();
  });

  test.each([false, true])("uses v1.2 addresses with replica configured = %s", async hasReplica => {
    const clients = { mwdiEsClient: "007", loggingEsClient: "020", dataStoreEsClient: "021" };
    if (hasReplica) clients.mwdiReplicaEsClient = "018";
    const parameter = Object.entries(clients).map(([name, suffix]) => ({
      "parameter-name": name,
      value: "dpmdp-1-2-0-es-c-es-1-0-0-" + suffix
    }));
    findFunctionNode(parameters, "p2ResolveEsAddress").parameter = parameter;
    await run();
    const context = startReplicaLeaderLoop.mock.calls[0][0];
    expect(context.mwdiEsClient).toMatchObject({
      [attrs.GLOBAL_CLASS.UUID]: parameter[0].value, url: "http://127.0.0.1:3015"
    });
    expect(context.mwdiReplicaEsClient).toBeUndefined();
    expect(context.runtimeConfig.service.mwdiReadMode).toBe("direct");
    expect(require("../../core/replicaStateStore.js").loadLastReplicaTime).not.toHaveBeenCalled();
    expect(startProcessingWorkerPoolRedis.mock.calls[0][0].mwdiReplicaEsClient).toBe(context.mwdiEsClient);
  });

  test("starts once and passes current runtime controls to the worker pools", async () => {
    const first = run();
    const second = run();
    await expect(first).resolves.toEqual(await second);

    expect(p1LoadParameters.run).toHaveBeenCalledTimes(1);
    expect(startMonitoringServer).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), {
      enabled: true,
      port: 8040
    });
    expect(startReplicaLeaderLoop).toHaveBeenCalledWith(expect.objectContaining({
      replicaMinimumCycleDelayMs: 3000,
      runtimeConfig: expect.any(Object)
    }));
    expect(startProcessingWorkerPoolRedis).toHaveBeenCalledWith(expect.objectContaining({
      workerCount: 2,
      maxWorkerCount: 8,
      readCount: 6,
      kafkaConsumerTypes: "APT,MYCOM,NETEXPLORER",
      storingOptions: expect.any(Object)
    }));
    expect(startKafkaOutboundWorkerPool).toHaveBeenCalledWith(expect.objectContaining({
      readCount: 10,
      staleMessageIdleMs: 300000,
      heartbeatIntervalMs: 60000,
      kafkaMaxSingleMessageBytes: 900000
    }));
  });

  test("direct mode reads control constructs from MWDI without loading the replica checkpoint", async () => {
    loadRuntimeConfig.mockReturnValue({
      monitoring: { enabled: true },
      redis: {},
      service: { mwdiReadMode: "direct" }
    });

    await run();

    expect(require("../../core/replicaStateStore.js").loadLastReplicaTime)
      .not.toHaveBeenCalled();
    expect(startProcessingWorkerPoolRedis).toHaveBeenCalledWith(expect.objectContaining({
      mwdiReplicaEsClient: expect.objectContaining({ [attrs.GLOBAL_CLASS.UUID]: "dpmdp-1-2-0-es-c-es-1-0-0-007" }),
      processDevice: require("./p2ProcessDevice/P2ProcessDevice")
    }));
    expect(startReplicaLeaderLoop).toHaveBeenCalledWith(expect.objectContaining({
      runtimeConfig: expect.objectContaining({
        service: expect.objectContaining({ mwdiReadMode: "direct" })
      })
    }));
  });

  test.each([true, false])("validates storage and drains cleanup with flag %s", async enabled => {
    const storage = require('../../infra/elasticSearch/storageOptimization');
    const cleanup = require('../../runtime/kafka/kafkaPayloadCleanupWorker');
    loadRuntimeConfig.mockReturnValue({ service: {
      kafkaPayloadCleanupEnabled: enabled,
      kafkaPayloadCleanupBatchSize: 25,
      kafkaPayloadCleanupMaxBacklog: 200
    } });
    await run();
    expect(storage.prepareStorage).toHaveBeenCalledWith(
      expect.objectContaining({ [attrs.GLOBAL_CLASS.UUID]: 'dpmdp-1-2-0-es-c-es-1-0-0-021' }), expect.any(Object), expect.any(Object)
    );
    const options = { cleanupEnabled: enabled, cleanupBatchSize: 25, cleanupMaxBacklog: 200 };
    expect(cleanup.start).toHaveBeenCalledWith(expect.objectContaining(options));
    expect(cleanup.start).toHaveBeenCalledTimes(1);
    expect(startKafkaOutboundWorkerPool).toHaveBeenCalledWith(expect.objectContaining(options));
    expect(storage.prepareStorage.mock.invocationCallOrder[0])
      .toBeLessThan(startProcessingWorkerPoolRedis.mock.invocationCallOrder[0]);
  });

  test("incompatible schema prevents workers and allows initialization retry", async () => {
    const storage = require('../../infra/elasticSearch/storageOptimization');
    const failure = Object.assign(new Error('Incompatible datastore mapping: payload.enabled must be false'), {
      stage: 'storageOptimization', reason: 'DATASTORE_MAPPING_INCOMPATIBLE',
      details: { index: 'existing-datastore' }
    });
    storage.prepareStorage.mockRejectedValueOnce(failure);
    await expect(run()).rejects.toBe(failure);
    expect(startProcessingWorkerPoolRedis).not.toHaveBeenCalled();
    expect(startKafkaOutboundWorkerPool).not.toHaveBeenCalled();
    expect(require('../../runtime/kafka/kafkaPayloadCleanupWorker').start).not.toHaveBeenCalled();
    await expect(run()).resolves.toBeDefined();
  });

  test.each([{ kafkaPayloadCleanupBatchSize: 0 }, { kafkaPayloadCleanupBatchSize: 501 },
    { kafkaPayloadCleanupBatchSize: 1.5 }, { kafkaPayloadCleanupMaxBacklog: 0 }])(
    "rejects invalid cleanup limits %o before starting workers", async service => {
      loadRuntimeConfig.mockReturnValue({ service });
      await expect(run()).rejects.toThrow();
      expect(startProcessingWorkerPoolRedis).not.toHaveBeenCalled();
      expect(startKafkaOutboundWorkerPool).not.toHaveBeenCalled();
    }
  );

  test("normalizes initialization errors and permits a later retry", async () => {
    p1LoadParameters.run.mockRejectedValueOnce(new Error("functionName missing from parameters"));
    await expect(run()).rejects.toMatchObject({ message: "Parameters missing or invalid" });

    await expect(run()).resolves.toEqual(expect.objectContaining({
      kafkaConnectionList: ["aptProvider", "mycomProvider", "netexplorerProvider"].map(connection)
    }));
    expect(p1LoadParameters.run).toHaveBeenCalledTimes(2);
  });
});
