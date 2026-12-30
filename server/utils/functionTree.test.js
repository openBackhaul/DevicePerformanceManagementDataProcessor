jest.mock("../infra/onf/onfAdapter", () => ({ readControlConstruct: jest.fn() }));
jest.mock("../service/LoggingService", () => ({ getLogger: () => ({ error: jest.fn() }) }));
const { loadFunctionParameters: load, findFunctionNode: find, getParamsByPurpose } = require("./functionTree");
const { run } = require("../genericFunctions/p1LoadParameters/P1LoadParameters");
const { ERRORS } = require("../genericFunctions/p1LoadParameters/ErrorsEnum");
const resolver = require("../genericFunctions/p2ResolveEsAddress");
const { loadConfigFile } = require("./config");
const file = loadConfigFile();
const root = "core-model-1-4:control-construct";
const pac = "function-profile-1-0:function-profile-pac";
const cap = "function-profile-capability";
const stream = "p2StreamPmData";

test("loads the whole stream without mutating the control construct", async () => {
  const snapshot = JSON.stringify(file);
  const { parameters, configFile } = await run({ functionName: stream, configFile: file });
  expect(configFile).toBe(file);
  expect(JSON.stringify(file)).toEqual(snapshot);
  expect(load(file[root], stream)).toEqual(parameters);
  const device = find(parameters, "p3ProcessDevice");
  expect(getParamsByPurpose(device, "p3ProcessDevice", "subfunction name").map(x => x.value))
    .toEqual(device["sub-function"].map(x => x["function-name"]));
  expect(device.parameter).toHaveLength(7);
  expect(find(parameters, "p3LoadRawCc")["sub-function"].map(x => x["function-name"]))
    .toEqual(["p1ReduceData", "p2DiscardIrrelevantPmRecords", "p1CalculateInterfacePmDataQuality"]);
  expect(getParamsByPurpose(parameters, "p2FormattingOutputOnf", "subfunction name")[0].value)
    .toBe("p1ExtractData");
  expect(getParamsByPurpose(parameters, "p2FormattingOutputOnf", "fieldsFilter")).toHaveLength(2);
  expect(find(parameters, "p2IterateAiPmSlices").parameter).toHaveLength(3);
  expect(find(parameters, "p2IterateEcPmSlices").parameter).toHaveLength(5);
});

test.each([
  "p2StreamPmData", "p1InitKafka", "p2ResolveEsAddress", "p3ProcessDevice",
  "p2FormattingOutputApt", "p2FormattingOutputOnf", "p1ExtractData", "p1TransmittingKafka",
  "p3LoadRawCc", "p1ReduceData", "p3CreateResultCc", "p2IterateAiPmSlices", "p2IterateEcPmSlices",
  "p1CalculateEthernetKpis", "p2CalculateUtilization", "p1CategorizeDataVolume", "p1ListUpdatedCcs"
])("finds %s by resolved name and in the stream", name => {
  expect(load(file, name)["function-name"]).toBe(name);
  expect(find(load(file, stream), name)).toBeTruthy();
});

test.each(["embedYourself", "provideDeviceDataStoreDump", "documentPmDataProcessing", "initiatePmDataUpdate"])
  ("loads service profile %s", name => expect(load(file, name)["sub-function"].length).toBeGreaterThan(0));

test("reads both earlier versions", () => {
  expect(load(require("../database/config-v1-0.json"), "p1StreamPmData")).toBeTruthy();
  expect(find(load(require("../database/config-v1-1.json"), stream), "p1ResolveEsAddress")).toBeTruthy();
});

test.each(["cycle", "missing child", "missing parameter", "duplicate", "missing selector", "invalid name"])
  ("maps %s to the loader schema error", async fault => {
    const configFile = JSON.parse(JSON.stringify(file));
    const profiles = configFile[root]["profile-collection"].profile;
    const profile = id => profiles.find(p => p.uuid.endsWith("function-p-" + id));
    const device = profile("150")[pac][cap];
    if (fault === "cycle") device["sub-function-list"].push(profile("020").uuid);
    if (fault === "missing child") device["sub-function-list"].push("missing");
    if (fault === "missing parameter") device["parameter-list"] = [{ parameter: "missing" }];
    if (fault === "duplicate") profiles.push(profile("150"));
    if (fault === "missing selector") profile("180")[pac][cap]["function-name"] = "{derived from missing/stringValue}";
    if (fault === "invalid name") profile("180")[pac][cap]["function-name"] = "{derived from malformed}";
    await expect(run({ configFile, functionName: stream })).rejects.toThrow(ERRORS.ERR_INVALID_SCHEMA);
  });

test("propagates a configured function name change through both references", () => {
  const copy = JSON.parse(JSON.stringify(file));
  const selector = copy[root]["profile-collection"].profile.find(p => p.uuid.endsWith("string-p-154"));
  selector["string-profile-1-0:string-profile-pac"]["string-profile-configuration"]["string-value"] = "customApt";
  expect(find(load(copy, stream), "customApt")).toBeTruthy();
  expect(load(copy, "customApt")["function-name"]).toBe("customApt");
});

test.each(["mwdiEsClient", "dataStoreEsClient", "loggingEsClient"])("resolves %s from the actual profile", async esName => {
  const parameters = find(load(file, stream), "p2ResolveEsAddress");
  const { esAddress } = await resolver.run({ parameters, configFile: file, esName });
  const ltps = file[root]["logical-termination-point"];
  const server = ltp => ltps.find(item => item.uuid === ltp["server-ltp"][0]);
  const uuid = parameters.parameter.find(item => item["parameter-name"] === esName).value;
  const tcp = server(server(ltps.find(item => item.uuid === uuid)));
  const remote = tcp["layer-protocol"][0]["tcp-client-interface-1-0:tcp-client-interface-pac"]["tcp-client-interface-configuration"];
  expect(new URL(esAddress.url).port).toBe(String(remote["remote-port"]));
  expect(esAddress["index-alias"]).toBeTruthy();
});

test.each([true, false, "false", "true", undefined, 1])("only boolean true activates a profile (%p)", flag => {
  const copy = JSON.parse(JSON.stringify(file));
  const profile = copy[root]["profile-collection"].profile.find(p => p[pac]?.[cap]["function-name"] === stream);
  profile[pac]["function-profile-configuration"]["is-active"] = flag;
  expect(load(copy, stream)["is-active"]).toBe(flag === true);
});
