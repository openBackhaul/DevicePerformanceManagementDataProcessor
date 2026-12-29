# DPMDP Kafka delivery test

Docker uses Node 16 from the DPMDP image tag with Bookworm build tools for the
Kafka native module. This is a legacy test configuration. Node 16 is end of life
and Kafka client 1.9.0 declares Node 18 or newer. For local development,
run from server with Node 22. The consumer needs Kafka read and group access
and Elasticsearch 7 permissions to create indices, inspect mappings and write documents.

    npm ci
    npm test
    npm start

Edit server/database/config.json and restart to change subscriptions. Only
entries with enabled set to true are consumed. The original runtime selected
Apt, Mycom, Netexplorer and Dataquality. Iveritas is off by default.

Set broker, dedicated group, SSL PEM paths and Elasticsearch URL in
server/database/runtime.json. Environment overrides are KAFKA_BOOTSTRAP_SERVERS,
KAFKA_GROUP_ID, KAFKA_SSL_CA_LOCATION, KAFKA_SSL_CERTIFICATE_LOCATION,
KAFKA_SSL_KEY_LOCATION and ELASTICSEARCH_URL. Supply optional secrets through
KAFKA_SSL_KEY_PASSWORD and ELASTICSEARCH_API_KEY. As in DPMDP, the client
omits authentication when elasticsearchApiKey is empty, absent or set to
"API key not yet defined." Use the environment override for real keys.
Mount PEM files outside the image and use container paths in Docker.
Use plaintext only for a local unsecured Kafka broker.

Before subscribing to Kafka, the consumer checks Elasticsearch and prepares
the enabled indices. It waits 10 seconds after each temporary connection or
service failure and retries until successful. Authentication, permission and
mapping errors stop startup so you can correct the configuration.

## Verify delivery

Wait for partition assignment before triggering DPMDP. A fresh group starts
at latest. Existing groups resume committed offsets. For replay use a fresh
group and set kafkaAutoOffsetReset to earliest. Avoid sharing the group
with another application since Kafka splits partitions between consumers.

In Elasticsearch Dev Tools, replace CC_NAME with the URL-encoded mountName.

    GET dpmdpconsumerapt/_doc/CC_NAME

Each index uses dpmdpconsumer followed by the lowercase final segment of the
topic name. Enabled topics must have distinct suffixes. Compare
_source.message.messageId and eventTime with the producer output and
_source.timestamp with the UTC receipt time. Fields are stored without
indexing. The index stays open for writes and ID lookups. A previous run's
document can still exist, so check the message ID for each test.

Last successful write wins per CC per topic, including during replay.
Unscoped DATA_QUALITY_RESULT messages share the reserved ID _unscoped.
Malformed records and other messages missing mountName are logged with
partition and offset and skipped. Elasticsearch write failures retry and
can stall that partition. Disabling a topic preserves its existing data.

The inherited spec and testing folders describe the producer only.
This consumer has no HTTP API, embedding step or Redis dependency.
