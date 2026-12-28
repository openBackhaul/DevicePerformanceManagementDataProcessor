const { setTimeout: delay } = require('node:timers/promises');

function elasticsearchOptions(service, env) {
  const options = {
    node: env.ELASTICSEARCH_URL || service.elasticsearchUrl,
    requestTimeout: 60000
  };
  const apiKey = env.ELASTICSEARCH_API_KEY || service.elasticsearchApiKey;
  if (apiKey && apiKey !== 'API key not yet defined.') {
    options.auth = { apiKey };
  }
  return options;
}

async function initializeElasticsearch(client, indices, wait = delay) {
  while (true) {
    try {
      await client.info();
      for (const index of indices.values()) await ensureIndex(client, index);
      return;
    } catch (error) {
      const temporary = ['ConnectionError', 'TimeoutError', 'NoLivingConnectionsError'].includes(error.name)
        || [408, 429, 500, 502, 503, 504].includes(error.statusCode);
      if (!temporary) throw error;
      console.warn('Elasticsearch startup failed, retrying in 10 seconds', {
        error: error.name, status: error.statusCode
      });
      await wait(10000);
    }
  }
}

function enabledIndices({ topics }) {
  const indices = new Map();
  const names = new Set();
  for (const { name, enabled } of topics) {
    if (enabled !== true) continue;
    const suffix = String(name).split('.').pop().toLowerCase();
    const index = 'dpmdpconsumer' + suffix;
    if (typeof name !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(name) ||
        !suffix || index.length > 255 || names.has(index)) {
      throw new Error('Invalid topic or duplicate Elasticsearch index for ' + name);
    }
    names.add(index);
    indices.set(name, index);
  }
  if (!indices.size) throw new Error('No enabled Kafka topics');
  return indices;
}

const mappings = {
  dynamic: 'strict',
  properties: {
    timestamp: { type: 'date', index: false, doc_values: false },
    message: { type: 'object', enabled: false }
  }
};

async function ensureIndex(client, index) {
  const exists = await client.indices.exists({ index });
  if (!exists.body) {
    try {
      await client.indices.create({ index, body: { mappings } });
      return;
    } catch (error) {
      if (error.meta?.body?.error?.type !== 'resource_already_exists_exception') throw error;
    }
  }
  const { body } = await client.indices.getMapping({ index });
  const actual = body[index]?.mappings;
  const fields = actual?.properties;
  if (actual?.dynamic !== 'strict' || actual._source?.enabled === false ||
      fields?.message?.enabled !== false || fields.timestamp?.type !== 'date' ||
      fields.timestamp.index !== false || fields.timestamp.doc_values !== false) {
    throw new Error('Incompatible Elasticsearch mapping for ' + index);
  }
}

function documentFor(value) {
  const message = JSON.parse(value.toString('utf8'));
  let id = message?.mountName?.trim();
  if (!id && message?.messageType === 'DATA_QUALITY_RESULT') id = '_unscoped';
  if (!id || Buffer.byteLength(id) > 512) throw new Error('Invalid mountName');
  return { id, body: { timestamp: new Date().toISOString(), message } };
}

function handler(client, indices) {
  return async ({ topic, partition, message }) => {
    const index = indices.get(topic);
    if (!index) throw new Error('Unexpected topic ' + topic);
    const position = { topic, partition, offset: message.offset };
    let document;
    try {
      document = documentFor(message.value);
    } catch {
      console.warn('Skipping invalid DPMDP envelope or missing CC', position);
      return;
    }
    // Confluent stores offsets after eachMessage resolves and seeks back on rejection.
    try {
      await client.index({ index, ...document });
      console.log('Stored', { ...position, index, id: document.id });
    } catch (error) {
      console.error('Elasticsearch write failed, retrying', position, error.name, error.statusCode);
      await delay(1000);
      throw new Error('Elasticsearch write failed');
    }
  };
}

module.exports = { initializeElasticsearch, elasticsearchOptions, enabledIndices, ensureIndex, handler };
