const { Kafka } = require('@confluentinc/kafka-javascript').KafkaJS;
const { Client } = require('@elastic/elasticsearch');
const { elasticsearchOptions, enabledIndices, initializeElasticsearch, handler } = require('./consumer');
const { service } = require('./database/runtime.json');
const env = process.env;

function getTlsConfig() {
  const protocol = service.kafkaSecurityProtocol;
  if (protocol === 'plaintext') return { 'security.protocol': protocol };
  if (protocol !== 'ssl') throw new Error('Expected ssl or plaintext');
  const config = {
    'security.protocol': protocol,
    'ssl.ca.location': env.KAFKA_SSL_CA_LOCATION || service.kafkaSslCaLocation,
    'ssl.certificate.location': env.KAFKA_SSL_CERTIFICATE_LOCATION || service.kafkaSslCertificateLocation,
    'ssl.key.location': env.KAFKA_SSL_KEY_LOCATION || service.kafkaSslKeyLocation
  };
  if (env.KAFKA_SSL_KEY_PASSWORD) config['ssl.key.password'] = env.KAFKA_SSL_KEY_PASSWORD;
  return config;
}

async function main() {
  const indices = enabledIndices(require('./database/config.json'));
  const client = new Client(elasticsearchOptions(service, env));
  const consumer = new Kafka().consumer({
    'bootstrap.servers': env.KAFKA_BOOTSTRAP_SERVERS || service.kafkaBootstrapServers,
    'client.id': service.kafkaClientId,
    'group.id': env.KAFKA_GROUP_ID || service.kafkaGroupId,
    'auto.offset.reset': service.kafkaAutoOffsetReset,
    'allow.auto.create.topics': false,
    'max.partition.fetch.bytes': 5242880,
    ...getTlsConfig()
  });

  let connected = false;
  async function close() {
    try {
      if (connected) await consumer.disconnect();
    } finally {
      await client.close();
    }
  }
  try {
    await initializeElasticsearch(client, indices);
    await consumer.connect();
    connected = true;
    const topics = [...indices.keys()];
    await consumer.subscribe({ topics });
    await consumer.run({ eachMessage: handler(client, indices) });
    console.log('Subscribed to', topics);
    let closing = false;
    function shutdown() {
      if (closing) return;
      closing = true;
      close().catch(fail);
    }
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    await close();
    throw error;
  }
}

function fail(error) {
  console.error(error.name, error.message);
  process.exitCode = 1;
}

main().catch(fail);
