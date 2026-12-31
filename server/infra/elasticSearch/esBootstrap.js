const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const onfAdapter = require("../onf/onfAdapter");
const { withRetry } = require("../../utils/retry");

async function ensureIndex(client, indexName, mappingBody, logger) {
  const exists = await withRetry(
    async () => client.indices.exists({ index: indexName }),
    { label: `indices.exists:${indexName}`, retryIntervalMs: 10000, logger }
  ).catch((error) => {
      logger.error(
        {
          label: "indices.exists",
          error: error.message || error
        },
        `Failed to check if index ${indexName} exists in Elasticsearch`
      );
    });

  if (exists?.body) {
    return { created: false };
  }

  await withRetry(
    async () =>
      client.indices.create({
        index: indexName,
        body: mappingBody
      }),
    { label: `indices.create:${indexName}`, retryIntervalMs: 10000, logger }
  ).catch((error) => {
      logger.error(
        {
          label: "indices.create",
          error: error.message || error
        },
        `Failed to create index ${indexName} in Elasticsearch`
      );
    });

  return { created: true };
}

async function ensureIndicesAndMappings(esClients, logger) {
  const replicaClient = esClients.mwdiReplicaEsClient && await onfAdapter.getEsClient(
    false,
    esClients.mwdiReplicaEsClient[attrs.GLOBAL_CLASS.UUID],
    esClients.mwdiReplicaEsClient,
    logger
  );

  const loggingClient = await onfAdapter.getEsClient(
    false,
    esClients.loggingEsClient[attrs.GLOBAL_CLASS.UUID],
    esClients.loggingEsClient,
    logger
  );

  const dataStoreClient = await onfAdapter.getEsClient(
    false,
    esClients.dataStoreEsClient[attrs.GLOBAL_CLASS.UUID],
    esClients.dataStoreEsClient,
    logger
  );

  if (replicaClient) {
    await ensureIndex(
      replicaClient,
      esClients.mwdiReplicaEsClient[attrs.ES_CLIENT.INDEX_ALIAS],
      {
        mappings: {
          properties: {
            "core-model-1-4:control-construct": { type: "flattened" },
            "last-complete-control-construct-update-time": { type: "date" },
            [attrs.SERVICE_RECORD_PROFILE.OPERATION_NAME]: { type: "text" },
            [attrs.SERVICE_RECORD_PROFILE.ORIGINATOR]: { type: "text" },
            [attrs.HTTP_SERVER.RELEASE_NUMBER]: { type: "text" },
            [attrs.SERVICE_RECORD_PROFILE.RESPONSE_CODE]: { type: "integer" },
            [attrs.SERVICE_RECORD_PROFILE.STRINGIFIED_BODY]: { type: "text" },
            [attrs.SERVICE_RECORD_PROFILE.STRINGIFIED_RESPONSE]: { type: "text" },
            [attrs.SERVICE_RECORD_PROFILE.TIMESTAMP]: { type: "date"},
            [attrs.SERVICE_RECORD_PROFILE.TRACE_INDICATOR]: { type: "text" },
            [attrs.SERVICE_RECORD_PROFILE.USER]: { type: "text"},
            [attrs.SERVICE_RECORD_PROFILE.XCORRELATOR]: { type: "keyword"}
          }
        }
      },
      logger
    );
  }

  await ensureIndex(
    loggingClient,
    esClients.loggingEsClient[attrs.ES_CLIENT.INDEX_ALIAS],
    {
      mappings: {
        properties: {
          jobName: { type: "text" },
          periodEndTime: { type: "date" },
          periodStartTime: { type: "date" },
          timestamp: { type: "date" },
          replicated: { type: "long" },
          updatedMountNames: { type: "text" },
          status: { type: "text" },
          total: { type: "long" },
          updated: { type: "long" },
          error: { type: "text" },
        }
      }
    },
    logger
  );

  await ensureIndex(
    dataStoreClient,
    esClients.dataStoreEsClient[attrs.ES_CLIENT.INDEX_ALIAS],
    {
      mappings: {
        properties: {
          mountName: { type: "keyword" },
          "mount-name": { type: "keyword" },
          payload: { type: "object", enabled: false },
          locked: { type: "boolean" },
          timestamp: { type: "date" },
          "processing-data": {
            type: "object",
            enabled: false
          },
          batch: {
            type: "nested",
            properties: {
              batchTimestamp: { type: "date" },
              resultCc: { type: "object", enabled: false }
            }
          },
          "interface-metadata-list": {
            type: "nested",
            properties: {
              [attrs.GLOBAL_CLASS.UUID]: { type: "keyword" },
              mostRecentPeriodEndTime: { type: "date" },
              mostRecentPeriodEndTime24: { type: "date" }
            }
          },
          "result-data": {
            type: "object",
            properties: {
              "batch-timestamp": { type: "date" },
              "result-cc": { type: "object", enabled: false }
            }
          }
        }
      }
    },
    logger
  );
}

module.exports = {
  ensureIndicesAndMappings
};
