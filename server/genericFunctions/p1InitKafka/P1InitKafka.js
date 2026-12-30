// DPMDP owns the shared producer pool and its retry / shutdown lifecycle.
const { createInitializer } = require("./initialize");
const { getParamsByPurpose } = require("../../utils/functionTree");
const { readKafkaAddress } = require("../../utils/ltpResolution");
const onfAdapter = require("../../infra/onf/onfAdapter");

module.exports = createInitializer({
  getParamsByPurpose,
  readKafkaAddress,
  connectProducer: options => onfAdapter.connectKafkaProducer(options, null, options.logger)
});
