const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const os = require("os");
const crypto = require("crypto");
const { findFunctionNode, getParamFromFunction } = require("../../utils/functionTree");
const { acquireLock, renewLock, releaseLock } = require("../../infra/redis/redisLock");
const { sleep } = require("../../utils/retry");
const { loadRuntimeConfig } = require("../../utils/config");
const { AppState } = require("../../core/appState");
const { registerGracefulShutdown } = require("../../core/gracefulShutdown");
const { startMonitoringServer } = require("../../core/monitoringServer");

const { ensureIndicesAndMappings } = require("../../infra/elasticSearch/esBootstrap.js");

const p1LoadParameters = require("../../genericFunctions/p1LoadParameters/P1LoadParameters");
const p2ResolveEsAddress = require("../../genericFunctions/p2ResolveEsAddress");
const p1InitKafka = require("../../genericFunctions/p1InitKafka/P1InitKafka");

const p1MaintainDs = require("../p1StreamPmData/p1MaintainDs/P1MaintainDs");
const p2ProcessDevice = require("./p2ProcessDevice/P2ProcessDevice");
const { startReplicaLeaderLoop } = require("../../runtime/replica/replicaLeaderLoop");
const { startProcessingWorkerPoolRedis } = require("../../runtime/processing/processingWorkerPoolRedis");
const { startKafkaOutboundWorkerPool } = require("../../runtime/kafka/kafkaOutboundWorker");
const { startRetryWorkerPool } = require("../../runtime/processing/retryWorker");
const ERRORS = require("../p1StreamPmData/ErrorsEnum");

const logger = require('../../service/LoggingService.js').getLogger();
const appState = new AppState();
let initializationPromise = null;

function buildProcessingError(message, stage = "p2StreamPmData", details, cause) {
  const error = new Error(message);
  error.stage = stage;
  if (details) error.details = details;
  if (cause) error.cause = cause;
  return error;
}

function normalizeProcessingError(error) {
  if (error instanceof Error && error.stage === "storageOptimization") return error;
  if (error instanceof Error && ERRORS.knownErrors.has(error.message)) return error;

  const normalized = String(error?.message || error || "").toLowerCase();
  let message = ERRORS.GENERAL_PROCESSING_ERROR;
  if (normalized.includes("parameter") || normalized.includes("functionname")) {
    message = ERRORS.PARAMETERS_INVALID;
  } else if (normalized.includes("config")) {
    message = ERRORS.CONFIG_FILE_NOT_PROVIDED;
  } else if (normalized.includes("es address") || normalized.includes("elastic")) {
    message = ERRORS.ES_ADDRESS_NOT_RESOLVED;
  } else if (normalized.includes("kafka")) {
    message = ERRORS.KAFKA_SESSION_NOT_ESTABLISHED;
  }
  return buildProcessingError(message, error?.stage || "p2StreamPmData", {
    originalError: error
  }, error instanceof Error ? error : undefined);
}


async function startCleanupLeaderLoop(context) {
    const lockKey = "dpmdp:lock:cleanup";
    const ttlMs = context.cleanupLockTtlMs || 300000;
    const cleanupPeriodHours = Number(
        getParamFromFunction(context.cleanupParameters, "p1MaintainDs", "dataStoreCleanupPeriod", 12)
    );

    while (true) {
        const token = await acquireLock(lockKey, ttlMs, context.logger);

        if (!token) {
            await sleep(10000);
            continue;
        }

        try {
            const renewer = setInterval(async () => {
                await renewLock(lockKey, token, ttlMs, context.logger).catch(() => {});
            }, Math.max(5000, Math.floor(ttlMs / 3)));

            try {
              await p1MaintainDs.run({
                parameters: context.cleanupParameters,
                dataStoreEsClient: context.dataStoreEsClient,
                loggingEsClient: context.loggingEsClient,
                logger: context.logger
              });
            } finally {
              clearInterval(renewer);
            }
        } finally {
            await releaseLock(lockKey, token, context.logger).catch(() => {});
        }

        await sleep(cleanupPeriodHours * 3600 * 1000);
    }
}

/**
 * Request:
 * {
 * }
 *
 * Response:
 * {
 *   instanceId,
 *   kafkaConnectionList,
 *   appState
 * }
 */
async function initialize() {
 try {
  // Loading the tree is the bootstrap step. Check activation before any side effects.
  const loaded = await p1LoadParameters.run({ functionName: "p2StreamPmData" });
  const stream = loaded.parameters;
  if (!stream) throw new Error(ERRORS.PARAMETERS_INVALID);
  if (stream["is-active"] !== true) {
    logger.info("Skipping inactive p2StreamPmData");
    return;
  }

  function requiredChild(parent, name) {
    const child = parent["sub-function"]?.find(item => item["function-name"] === name);
    if (child?.["is-active"] !== true) {
      logger.error({ functionName: name }, "Required function missing or inactive");
      throw new Error(ERRORS.PARAMETERS_INVALID);
    }
    return child;
  }

  requiredChild(stream, "p1LoadParameters");
  const esResolverParameters = requiredChild(stream, "p2ResolveEsAddress");
  const p1InitKafkaParameters = requiredChild(stream, "p1InitKafka");
  const discoveryParameters = requiredChild(stream, "p1ListUpdatedCcs");
  const deviceParameters = requiredChild(stream, "p3ProcessDevice");
  // The outbound worker sends device formats, not the stream-level quality report.
  const p1TransmittingKafkaParameters = requiredChild(deviceParameters, "p1TransmittingKafka");
  const p1MaintainDsParameters = findFunctionNode(stream, "p1MaintainDs");

  const runtimeConfig = loadRuntimeConfig() || {};
  const redisConfig = runtimeConfig.redis || {};
  const serviceConfig = runtimeConfig.service || {};
  require("../../core/performanceMetrics").configure(
    runtimeConfig.monitoring?.performanceTimings || {}, logger
  );

  global.KAFKA_PRODUCER_MESSAGE_MAX_BYTES = Number(
    serviceConfig.kafkaProducerMessageMaxBytes || 5242880
  );
  global.KAFKA_DELIVERY_TIMEOUT_MS = Number(serviceConfig.kafkaDeliveryTimeoutMs || 60000);
  global.KAFKA_REQUEST_TIMEOUT_MS = Number(serviceConfig.kafkaRequestTimeoutMs || 30000);
  global.KAFKA_SOCKET_TIMEOUT_MS = Number(serviceConfig.kafkaSocketTimeoutMs || 30000);
  global.KAFKA_MAX_SINGLE_MESSAGE_BYTES = Number(
    serviceConfig.kafkaMaxSingleMessageBytes || 900000
  );
  global.KAFKA_LINGER_MS = Number(serviceConfig.kafkaLingerMs ?? 50);
  global.KAFKA_BATCH_SIZE = Number(serviceConfig.kafkaBatchSize || 1048576);
  global.KAFKA_BATCH_NUM_MESSAGES = Number(serviceConfig.kafkaBatchNumMessages || 500);
  global.KAFKA_COMPRESSION_TYPE = serviceConfig.kafkaCompressionType || "lz4";
  global.KAFKA_ACKS = serviceConfig.kafkaAcks || "all";
  global.KAFKA_ENABLE_IDEMPOTENCE = String(serviceConfig.kafkaEnableIdempotence ?? true);

  const instanceId = `${os.hostname()}-${process.pid}-${crypto.randomUUID()}`;

  registerGracefulShutdown(appState, logger, {
    shutdownGraceMs: (((runtimeConfig || {}).service || {}).shutdownGraceMs) || 30000
  });

  startMonitoringServer(appState, logger, {
    enabled: ((((runtimeConfig || {}).monitoring || {}).enabled) !== false),
    port: ((((runtimeConfig || {}).service || {}).httpPort) || 8040)
  });

  async function resolveClient(esName) {
    const { esAddress } = await p2ResolveEsAddress.run({
      parameters: esResolverParameters,
      configFile: loaded.configFile,
      esName
    });
    const entry = esResolverParameters.parameter.find(item => item?.["parameter-name"] === esName);
    return { ...esAddress, [attrs.GLOBAL_CLASS.UUID]: entry.value };
  }

  const mwdiEsClient = await resolveClient("mwdiEsClient");
  const loggingEsClient = await resolveClient("loggingEsClient");
  const dataStoreEsClient = await resolveClient("dataStoreEsClient");

  await ensureIndicesAndMappings(
    {
      loggingEsClient,
      dataStoreEsClient
    },
    logger
  );

  await require('../../infra/elasticSearch/storageOptimization').prepareStorage(dataStoreEsClient, serviceConfig, logger);
  const cleanupOptions = {
    cleanupEnabled: serviceConfig.kafkaPayloadCleanupEnabled === true,
    cleanupBatchSize: Number(serviceConfig.kafkaPayloadCleanupBatchSize ?? 100),
    cleanupMaxBacklog: Number(serviceConfig.kafkaPayloadCleanupMaxBacklog ?? 10000)
  };
  if (!Number.isInteger(cleanupOptions.cleanupBatchSize) || cleanupOptions.cleanupBatchSize < 1 || cleanupOptions.cleanupBatchSize > 500 ||
      !Number.isInteger(cleanupOptions.cleanupMaxBacklog) || cleanupOptions.cleanupMaxBacklog < 1) {
    throw new Error('Invalid Kafka cleanup limits');
  }

  logger.info(
    { mwdiReadMode: "direct", ccSourceIndex: mwdiEsClient[attrs.ES_CLIENT.INDEX_ALIAS] },
    "Selected MWDI discovery and CC read mode"
  );

  const kafkaInit = await p1InitKafka.run({
    parameters: p1InitKafkaParameters,
    configFile: loaded.configFile,
    logger
  });

  
  // Each transmission profile maps format -> client UUID and format -> consumer.
  const enabledClients = new Set(kafkaInit.kafkaConnectionList
    .filter(client => client.type !== "consumer").map(client => client.kafkaClientUuid));
  const consumers = new Set();
  const qualityProfile = stream["sub-function"].find(node => node["function-name"] === "p1TransmittingKafka");
  for (const profile of [p1TransmittingKafkaParameters, qualityProfile]) {
    if (profile?.["is-active"] !== true) continue;
    const enabledFormats = new Set(profile.parameter
      .filter(p => p.purpose === "kafkaClient" && enabledClients.has(p.value))
      .map(p => p["parameter-name"]));
    for (const param of profile.parameter) {
      if (param.purpose === "kafkaConsumer" && enabledFormats.has(param["parameter-name"])) {
        consumers.add(param.value.trim().replace(/_/g, "").toUpperCase());
      }
    }
  }
  const consumerTypes = [...consumers].join(",");

  startReplicaLeaderLoop({
    logger,
    appState,
    updateParameters: discoveryParameters,
    mwdiEsClient,
    loggingEsClient,
    maxQueueLengthBeforeReplicaPause: Number(redisConfig.maxQueueLengthBeforeReplicaPause) || 20000,
    replicaPauseMsWhenBacklogged: Number(redisConfig.replicaPauseMsWhenBacklogged) || 30000,
    replicaLockTtlMs: redisConfig.replicaLockTtlMs || 60000,
    replicaMinimumCycleDelayMs: Number(serviceConfig.replicaMinimumCycleDelayMs ?? 3000),
    runtimeConfig: {
      ...runtimeConfig, service: { ...serviceConfig, mwdiReadMode: "direct" }
    }
  }).catch((error) => logger.error({ error }, `Replica leader loop crashed: ${error.message || error}`));

  startProcessingWorkerPoolRedis({
    logger,
    instanceId,
    appState,
    workerCount: Number(serviceConfig.concurrency ?? 4),
    maxWorkerCount: Number(serviceConfig.maxProcessingConcurrency ?? 16),
    readCount: Number(serviceConfig.processingReadCount ?? 10),
    processDeviceParameters: deviceParameters,
    processDevice: p2ProcessDevice,
    kafkaConsumerTypes: consumerTypes,
    configFile: loaded.configFile,
    // Preserve the p2 request contract while selecting the actual CC source.
    mwdiReplicaEsClient: mwdiEsClient, // Existing worker input name until the device migration.
    dataStoreEsClient,
    storingOptions: {
      saveResultCc: serviceConfig.saveResultCc !== false,
      dataStoreWriteLockEnabled: serviceConfig.dataStoreWriteLockEnabled === true,
      atomicDataStoreUpsertEnabled: serviceConfig.atomicDataStoreUpsertEnabled === true
    },
    staleMessageIdleMs: Number(redisConfig.staleMessageIdleMs || 60000),
    workerIdleSleepMs: Number(serviceConfig.workerIdleSleepMs || 1000),
    // retry control
    maxRetryCount: Number(redisConfig.maxRetryCount || 1),
    deviceProcessingLockTtlMs: Number(redisConfig.deviceProcessingLockTtlMs || 30 * 60 * 1000)
  }).catch((error) => logger.error({ error }, "Worker pool crashed"));

  // Drain existing durable cleanup jobs even when new handoffs are disabled.
  require('../../runtime/kafka/kafkaPayloadCleanupWorker').start({
    ...cleanupOptions, dataStoreEsClient, logger, appState
  }).catch(error => logger.error({ error }, 'Kafka cleanup worker stopped'));

  startKafkaOutboundWorkerPool({
    ...cleanupOptions,
    logger,
    instanceId,
    appState,
    dataStoreEsClient,
    p1TransmittingKafkaParameters,
    kafkaConnectionList: kafkaInit.kafkaConnectionList,
    workerCount: Number(serviceConfig.kafkaOutboundConcurrency || 1),
    readCount: Number(serviceConfig.kafkaOutboundReadCount || 10),
    batchSize: Number(serviceConfig.kafkaOutboundBatchSize || 100),
    maxBatchBytes: Number(serviceConfig.kafkaOutboundMaxBatchBytes || 900 * 1024),
    staleMessageIdleMs: Number(serviceConfig.kafkaOutboundStaleMessageIdleMs || 300000),
    heartbeatIntervalMs: Number(serviceConfig.kafkaOutboundHeartbeatIntervalMs || 60000),
    kafkaFailureSleepMs: Number(serviceConfig.kafkaOutboundFailureSleepMs || 10000),
    workerIdleSleepMs: Number(serviceConfig.kafkaOutboundWorkerIdleSleepMs || 1000),
      // kafka producer config for sendBatch
    kafkaProducerMessageMaxBytes: serviceConfig.kafkaProducerMessageMaxBytes || 5242880,
    kafkaSocketRequestMaxBytes: serviceConfig.kafkaSocketRequestMaxBytes || 10485760,
    kafkaMaxSingleMessageBytes: serviceConfig.kafkaMaxSingleMessageBytes || 900000,
    kafkaOversizedMessageMode: serviceConfig.kafkaOversizedMessageMode || "ERROR"
  }).catch((error) =>
    logger.error(
      { err: error, errorMessage: error?.message, stack: error?.stack },
      "Kafka outbound worker pool crashed"
    )
  );

  startRetryWorkerPool({
    logger,
    instanceId,
    appState,
     // keep one retry worker; it only requeues metadata, not full CCs
    workerCount: Number(redisConfig.retryWorkerCount || 1),
     // run retry cycle every 2 hours by default
    retryIntervalMs: Number(redisConfig.retryIntervalMs || 2 * 60 * 60 * 1000),
    // read small chunks, not 10k/20k into memory
    retryReadCount: Number(redisConfig.retryReadCount || 500),
     // allow large retry queue, but requeue up to this per cycle
    retryMaxRequeuePerCycle: Number(redisConfig.retryMaxRequeuePerCycle || 20000),

    staleMessageIdleMs: Number(redisConfig.staleMessageIdleMs || 60000),

    // false means do not retry immediately on startup
    retryRunImmediately: redisConfig.retryRunImmediately === true,
  }).catch((error) => logger.error({ error }, "Retry worker pool crashed")); 

  if (p1MaintainDsParameters?.["is-active"] === true) {
    startCleanupLeaderLoop({
      logger,
      cleanupParameters: p1MaintainDsParameters,
      dataStoreEsClient,
      loggingEsClient,
      cleanupLockTtlMs: redisConfig.cleanupLockTtlMs || 300000
    }).catch((error) => logger.error({ error }, "Cleanup leader loop crashed"));
  }

  return {
    instanceId,
    appState,
    kafkaConnectionList: kafkaInit.kafkaConnectionList
  };
 } catch (error) {
   const normalizedError = normalizeProcessingError(error);
   logger.error(
     {
       label: "p2-stream-pm-data",
       err: error,
       error: normalizedError.message,
       originalMessage: error?.message || String(error),
       stage: normalizedError.stage,
       reason: error?.reason,
       details: error?.details,
       stack: error?.stack
     },
     "Failed to initialize stream pm data"
   );
   throw normalizedError;
 }
}

function run() {
  if (initializationPromise) {
    logger.warn(
      { label: "p2-stream-pm-data.duplicate-start-skipped" },
      "DPMDP P2 stream processing is already initialized; duplicate startup was skipped"
    );
    return initializationPromise;
  }

  initializationPromise = initialize().then(result => {
    // An inactive stream did not start. Allow the next embed to reload its profile.
    if (!result) initializationPromise = null;
    return result;
  }).catch((error) => {
    initializationPromise = null;
    throw error;
  });
  return initializationPromise;
}

function resetInitializationForTest() {
  initializationPromise = null;
}

module.exports = {
  run,
  _internal: { resetInitializationForTest }
};
