 const assert = require("node:assert/strict");
const { createInitializer } = require(".");
const parameters = { parameter: [
  { purpose: "kafkaClient", "parameter-name": "aptProvider", value: "uuid" },
  { purpose: "kafkaTopicSwitch", "parameter-name": "aptTopic", value: "active" }
] };
async function test() {
  let calls = 0;
  const init = createInitializer({
    readKafkaAddress: () => ({ type: "producer", brokerList: ["localhost:9092"] }),
    connectProducer: () => { calls++; }
  });
  await init.run({ parameters, configFile: {} });
  parameters.parameter[1].value = "inactive";
  await init.run({ parameters, configFile: {} });
  assert.equal(calls, 1);
}
test().catch(error => { console.error(error); process.exitCode = 1; });
