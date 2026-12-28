const test = require('node:test');
const assert = require('node:assert/strict');
const { elasticsearchOptions, enabledIndices, handler, ensureIndex, initializeElasticsearch } = require('./consumer');
test('Elasticsearch uses only configured API keys', () => {
  const service = { elasticsearchUrl: 'http://localhost:9200' };
  for (const elasticsearchApiKey of [undefined, '', 'API key not yet defined.']) {
    assert.deepEqual(elasticsearchOptions({ ...service, elasticsearchApiKey }, {}), {
      node: service.elasticsearchUrl, requestTimeout: 60000
    });
  }
  service.elasticsearchApiKey = 'configured';
  assert.deepEqual(elasticsearchOptions(service, {}).auth, { apiKey: 'configured' });
  assert.deepEqual(elasticsearchOptions(service, { ELASTICSEARCH_API_KEY: 'override' }).auth,
    { apiKey: 'override' });
});

const indices = enabledIndices({ topics: [
  { name: 'A', enabled: true }, { name: 'B', enabled: true },
  { name: 'C', enabled: false }, { name: 'D' }
] });

test('only enabled topics with distinct index names', () => {
  assert.deepEqual([...indices.keys()], ['A', 'B']);
  assert.throws(() => enabledIndices({ topics: [] }));
  assert.throws(() => enabledIndices({ topics: ['A', 'a'].map(name => ({ name, enabled: true })) }));
});

test('schema keeps source and disables field indexing', async () => {
  let schema;
  await ensureIndex({ indices: {
    exists: async () => ({ body: false }),
    create: async ({ body }) => { schema = body.mappings; }
  } }, 'test');
  assert.equal(schema.properties.message.enabled, false);
  assert.equal(schema.properties.timestamp.index, false);
  assert.equal(schema.properties.timestamp.doc_values, false);
});

function record(topic, envelope) {
  return { topic, partition: 0, message: { offset: '1', value: Buffer.from(JSON.stringify(envelope)) } };
}

test('overwrites only the same CC in the same topic', async () => {
  const docs = new Map();
  const write = handler({ index: async ({ index, id, body }) => docs.set(index + '/' + id, body) }, indices);
  for (const topic of ['A', 'B', 'A']) {
    await write(record(topic, { mountName: 'cc', payload: docs.size }));
  }
  await write(record('A', { mountName: 'other' }));
  await write(record('A', { messageType: 'DATA_QUALITY_RESULT' }));
  await write(record('A', {}));
  assert.equal(docs.size, 4);
  const latest = docs.get('dpmdpconsumera/cc');
  assert.equal(latest.message.payload, 2);
  assert.ok(Date.parse(latest.timestamp));
  assert.ok(docs.has('dpmdpconsumera/_unscoped'));
});

test('write failure rejects the Kafka callback for redelivery', async () => {
  const write = handler({ index: async () => { throw new Error('offline'); } }, indices);
  await assert.rejects(write(record('A', { mountName: 'cc' })), /write failed/);
});

test('startup retries connection and index outages until ready', async () => {
  const waits = [];
  let attempts = 0;
  let created = 0;
  const client = {
    async info() {
      if (++attempts === 1) throw Object.assign(new Error(), { name: 'ConnectionError' });
    },
    indices: {
      async exists() {
        if (attempts === 2) throw Object.assign(new Error(), { statusCode: 503 });
        return { body: false };
      },
      async create() { created++; }
    }
  };
  await initializeElasticsearch(client, indices, ms => waits.push(ms));
  assert.deepEqual(waits, [10000, 10000]);
  assert.equal(attempts, 3);
  assert.equal(created, indices.size);
});

test('startup reports rejected credentials immediately', async () => {
  const denied = Object.assign(new Error('Unauthorized'), { statusCode: 401 });
  const client = { async info() { throw denied; } };
  await assert.rejects(initializeElasticsearch(client, indices, () => assert.fail('unexpected retry')), denied);
});

test('short index names use the last topic segment and reject collisions', () => {
  const topic = name => ({ name, enabled: true });
  const topics = [topic('raw.mw-sdnc-dpmdp.Netexplorer')];
  assert.deepEqual([...enabledIndices({ topics }).values()], ['dpmdpconsumernetexplorer']);
  assert.throws(() => enabledIndices({ topics: [...topics, topic('other.NETEXPLORER')] }));
  assert.throws(() => enabledIndices({ topics: [topic('raw.')] }));
});
