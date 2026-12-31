const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const { applyProfileCorrections } = require("./profileCorrections");

function getControlConstruct(configFile) {
  return configFile["core-model-1-4:control-construct"] || configFile;
}

function getProfileList(configFile) {
  return (((getControlConstruct(configFile) || {})[attrs.CONTROL_CONSTRUCT.PROFILE_COLLECTION] || {})[attrs.PROFILE_COLLECTION.PROFILE]) || [];
}

function getFunctionProfileData(profile) {
  const pac = profile["function-profile-1-0:function-profile-pac"] || {};

  return {
    capability: pac["function-profile-capability"] || {},
    configuration: pac["function-profile-configuration"] || {}
  };
}

function getStringProfileData(profile) {
  const pac = profile[attrs.STRING_PROFILE.PAC] || {};

  return {
    capability: pac[attrs.STRING_PROFILE.CAPABILITY] || profile.capability || {},
    configuration: pac[attrs.STRING_PROFILE.CONFIGURATION] || profile.configuration || {}
  };
}

function schemaError(detail) {
  const error = new Error(detail);
  error.code = "INVALID_PROFILE";
  throw error;
}

function resolveName(profile, byUuid) {
  const name = getFunctionProfileData(profile).capability["function-name"];
  if (typeof name !== "string" || !name.trim()) schemaError("Missing function name");
  if (!name.startsWith("{")) return name;
  const match = /^\{derived from ([^/\s]+)\/stringValue\}$/.exec(name);
  const target = match && byUuid.get(match[1]);
  const value = target && getStringProfileData(target).configuration[attrs.STRING_PROFILE.STRING_VALUE];
  if (typeof value !== "string" || !value.trim() || value.startsWith("{")) {
    schemaError("Invalid function reference in " + profile[attrs.GLOBAL_CLASS.UUID]);
  }
  return value;
}

function buildFunctionNode(functionProfile, byUuid, ancestors = new Set()) {
  const legacy = /^dpmdp-1-[01]-0-/.test(functionProfile[attrs.GLOBAL_CLASS.UUID]);
  if (ancestors.has(functionProfile[attrs.GLOBAL_CLASS.UUID])) schemaError("Profile cycle at " + functionProfile[attrs.GLOBAL_CLASS.UUID]);
  ancestors.add(functionProfile[attrs.GLOBAL_CLASS.UUID]);
  const functionData = getFunctionProfileData(functionProfile);

  const node = {
    "function-name": resolveName(functionProfile, byUuid),
    description: functionData.capability["function-description"] || "",
    "is-active": functionData.configuration["is-active"] === true,
    parameter: [],
    "sub-function": []
  };

  for (const parameterRef of functionData.capability["parameter-list"] || []) {
    const stringProfile = byUuid.get(parameterRef.parameter);
    if (!stringProfile && legacy) continue;
    if (!stringProfile) schemaError("Missing parameter " + parameterRef.parameter);

    const stringData = getStringProfileData(stringProfile);

    const purpose = stringData.capability["string-purpose"] || stringData.capability.purpose || "";
    if (!stringData.capability[attrs.STRING_PROFILE.STRING_NAME]) schemaError("Invalid parameter " + parameterRef.parameter);
    const parameter = {
      "parameter-name": stringData.capability[attrs.STRING_PROFILE.STRING_NAME],
      purpose: purpose === "subfunctionName" ? "subfunction name" : purpose,
      owner: parameterRef.owner || "platform",
      value: stringData.configuration[attrs.STRING_PROFILE.STRING_VALUE]
    };

    if (stringData.capability[attrs.STRING_PROFILE.PATTERN] !== undefined) {
      parameter[attrs.STRING_PROFILE.PATTERN] = stringData.capability[attrs.STRING_PROFILE.PATTERN];
    }

    if (stringData.capability[attrs.STRING_PROFILE.ENUMERATION] !== undefined) {
      parameter[attrs.STRING_PROFILE.ENUMERATION] = stringData.capability[attrs.STRING_PROFILE.ENUMERATION];
    }

    node.parameter.push(parameter);
  }

  for (const subFunctionUuid of functionData.capability["sub-function-list"] || []) {
    const subFunctionProfile = byUuid.get(subFunctionUuid);
    if (!subFunctionProfile && legacy) continue;
    if (!subFunctionProfile) schemaError("Missing subfunction " + subFunctionUuid);

    node["sub-function"].push(buildFunctionNode(subFunctionProfile, byUuid, ancestors));
  }

  ancestors.delete(functionProfile[attrs.GLOBAL_CLASS.UUID]);
  return node;
}

function loadFunctionParameters(configFile, functionName) {
  const profiles = applyProfileCorrections(getProfileList(configFile));
  const byUuid = new Map();
  for (const profile of profiles) {
    if (!profile?.[attrs.GLOBAL_CLASS.UUID] || byUuid.has(profile[attrs.GLOBAL_CLASS.UUID])) schemaError("Missing or duplicate profile UUID " + profile?.[attrs.GLOBAL_CLASS.UUID]);
    byUuid.set(profile[attrs.GLOBAL_CLASS.UUID], profile);
  }
  const functions = profiles.filter(profile => profile["function-profile-1-0:function-profile-pac"]);
  const functionProfile = functions.find(profile =>
    getFunctionProfileData(profile).capability["function-name"] === functionName
  ) || functions.find(profile => resolveName(profile, byUuid) === functionName);

  if (!functionProfile) {
    throw new Error("Function profile not found for " + functionName);
  }

  return buildFunctionNode(functionProfile, byUuid);
}

function findFunctionNode(tree, functionName) {
  if (!tree) {
    return null;
  }

  if (tree["function-name"] === functionName) {
    return tree;
  }

  for (const subFunction of tree["sub-function"] || []) {
    const hit = findFunctionNode(subFunction, functionName);
    if (hit) {
      return hit;
    }
  }

  return null;
}

function getParamFromFunction(tree, functionName, paramName, defaultValue, isParamList = false) {
  const functionNode = findFunctionNode(tree, functionName);

  if (!functionNode) {
    return defaultValue;
  }

  if (isParamList) {
    return functionNode.parameter || defaultValue;
  }

  const found = (functionNode.parameter || []).find(
    (item) => item && item["parameter-name"] === paramName
  );

  return found && found.value !== undefined ? found.value : defaultValue;
}

function getParamsByPurpose(tree, functionName, purpose) {
  const functionNode = findFunctionNode(tree, functionName);

  if (!functionNode) {
    return [];
  }

  return (functionNode.parameter || []).filter(
    (item) => item && item.purpose === purpose
  );
}

module.exports = {
  loadFunctionParameters,
  findFunctionNode,
  getParamFromFunction,
  getParamsByPurpose
};