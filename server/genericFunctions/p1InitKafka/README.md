# mw-sdn-p1-init-kafka

DPMDP p1InitKafka 1.1.0. The independent CommonJS entry point is initialize.js.
For native connections install @confluentinc/kafka-javascript ^1.3.0 as a peer.
Alternatively use createInitializer({ connectProducer, connectConsumer }) with
host-owned connection functions. DPMDP uses P1InitKafka.js to reuse its producer pool.

~~~js
const kafka = require("mw-sdn-p1-init-kafka");
const { kafkaConnectionList } = await kafka.run({ parameters, configFile });
// At application shutdown, disconnect sessions owned by the package.
await kafka.disconnect();
~~~

Pass the p1InitKafka subtree and wrapped or unwrapped control construct. The
initializer follows Kafka, HTTP and TCP LTPs. Provider and producer use the
producer connection. Consumer uses a group ID. Host adapters own their sessions.

Both aptTopic and aptTopicSwitch are accepted, likewise mycom, netexplorer and
pmDataQuality. Missing switches default to active. Conflicting or invalid switch
values fail. Inactive providers are skipped before address lookup.

Use securityProtocol ssl with sslCaLocation, sslCertificateLocation and
sslKeyLocation. Set actual certificate paths in config.json.
Unresolved placeholders are rejected for active SSL clients. The application
reads connection settings and destination selection from config.json alone.
Runtime settings still govern batching, retries, diagnostics and concurrency.
Run npm test for smoke checks or node genericFunctions/p1InitKafka/docker-check.cjs
from server for local mutual TLS on 127.0.0.1:9093.

The resolver uses onf-core-model-ap 2.1.2-f for ONF attribute names. DPMDP supplies these through onfAdapter.getOnfAttributes(). Standalone calls use the same library directly.
