const attrs = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
// Reconcile the published v1.2 JSON with +profileInstances.yaml without
// changing the control construct returned to callers or writing to disk.
const fn = "dpmdp-1-2-0-function-p-";
const str = "dpmdp-1-2-0-string-p-";
const derived = id => "{derived from " + str + id + "/stringValue}";
const functionPac = "function-profile-1-0:function-profile-pac";
const stringPac = attrs.STRING_PROFILE.PAC;

function applyProfileCorrections(profiles) {
  if (profiles.some(profile => !profile?.[attrs.GLOBAL_CLASS.UUID])) return profiles;
  const ids = new Set(profiles.map(profile => profile?.[attrs.GLOBAL_CLASS.UUID]));
  if (!ids.has(fn + "020")) return profiles;
  const selectors = profiles.find(p => p[attrs.GLOBAL_CLASS.UUID] === fn + "020")[functionPac]
    ?.["function-profile-capability"]?.["parameter-list"] || [];
  const deviceSelectors = selectors.filter(ref => /^dpmdp-1-2-0-string-p-15[1-7]$/.test(ref.parameter));
  const aiIds = {
    capacityCalculationFunction: "351",
    removeOutOfRangeLevelsFunction: "352",
    removeDefaultValueFunction: "353"
  };

  return profiles.map(profile => {
    const name = profile[stringPac]?.[attrs.STRING_PROFILE.CAPABILITY]?.[attrs.STRING_PROFILE.STRING_NAME];
    const aiId = aiIds[name];
    if (aiId && profile[attrs.GLOBAL_CLASS.UUID] === str + (Number(aiId) + 200) && !ids.has(str + aiId)) {
      return { ...profile, [attrs.GLOBAL_CLASS.UUID]: str + aiId };
    }
    if (profile[attrs.GLOBAL_CLASS.UUID] === str + "183" &&
        profile[stringPac]?.[attrs.STRING_PROFILE.CONFIGURATION]?.[attrs.STRING_PROFILE.STRING_VALUE] === "p2CalculateInterfacePmDataQuality") {
      return { ...profile, [stringPac]: { ...profile[stringPac],
        [attrs.STRING_PROFILE.CONFIGURATION]: { ...profile[stringPac][attrs.STRING_PROFILE.CONFIGURATION],
          [attrs.STRING_PROFILE.STRING_VALUE]: "p1CalculateInterfacePmDataQuality" }
      } };
    }
    const pac = profile[functionPac];
    if (!pac) return profile;
    const cap = { ...pac["function-profile-capability"] };
    let uuid = profile[attrs.GLOBAL_CLASS.UUID];
    if (uuid === derived("273") && !ids.has(fn + "440")) {
      uuid = fn + "440";
      cap["function-name"] = derived("273");
    }
    if (uuid === fn + "240" && cap["function-name"] === derived("181")) {
      cap["function-name"] = derived("182");
    }
    if (uuid === fn + "020" && ids.has(fn + "150") && deviceSelectors.length) {
      cap["parameter-list"] = selectors.filter(ref => !deviceSelectors.includes(ref));
    }
    if (uuid === fn + "150" && !cap["parameter-list"]?.length && deviceSelectors.length) {
      cap["parameter-list"] = deviceSelectors;
    }
    // Neither artifact defines 422/423. Never invent default PM values.
    if (uuid === fn + "410") {
      cap["parameter-list"] = (cap["parameter-list"] || []).filter(({ parameter }) =>
        ![str + "422", str + "423"].includes(parameter) || ids.has(parameter));
    }
    if (uuid === fn + "820" && !ids.has(fn + "840")) {
      cap["sub-function-list"] = (cap["sub-function-list"] || []).filter(id => id !== fn + "840");
    }
    return { ...profile, [attrs.GLOBAL_CLASS.UUID]: uuid, [functionPac]: { ...pac, "function-profile-capability": cap } };
  });
}

module.exports = { applyProfileCorrections };
