// Reconcile the published v1.2 JSON with +profileInstances.yaml without
// changing the control construct returned to callers or writing to disk.
const fn = "dpmdp-1-2-0-function-p-";
const str = "dpmdp-1-2-0-string-p-";
const derived = id => "{derived from " + str + id + "/stringValue}";
const functionPac = "function-profile-1-0:function-profile-pac";
const stringPac = "string-profile-1-0:string-profile-pac";

function applyProfileCorrections(profiles) {
  if (profiles.some(profile => !profile?.uuid)) return profiles;
  const ids = new Set(profiles.map(profile => profile?.uuid));
  if (!ids.has(fn + "020")) return profiles;
  const selectors = profiles.find(p => p.uuid === fn + "020")[functionPac]
    ?.["function-profile-capability"]?.["parameter-list"] || [];
  const deviceSelectors = selectors.filter(ref => /^dpmdp-1-2-0-string-p-15[1-7]$/.test(ref.parameter));
  const aiIds = {
    capacityCalculationFunction: "351",
    removeOutOfRangeLevelsFunction: "352",
    removeDefaultValueFunction: "353"
  };

  return profiles.map(profile => {
    const name = profile[stringPac]?.["string-profile-capability"]?.["string-name"];
    const aiId = aiIds[name];
    if (aiId && profile.uuid === str + (Number(aiId) + 200) && !ids.has(str + aiId)) {
      return { ...profile, uuid: str + aiId };
    }
    if (profile.uuid === str + "183" &&
        profile[stringPac]?.["string-profile-configuration"]?.["string-value"] === "p2CalculateInterfacePmDataQuality") {
      return { ...profile, [stringPac]: { ...profile[stringPac],
        "string-profile-configuration": { ...profile[stringPac]["string-profile-configuration"],
          "string-value": "p1CalculateInterfacePmDataQuality" }
      } };
    }
    const pac = profile[functionPac];
    if (!pac) return profile;
    const cap = { ...pac["function-profile-capability"] };
    let uuid = profile.uuid;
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
    return { ...profile, uuid, [functionPac]: { ...pac, "function-profile-capability": cap } };
  });
}

module.exports = { applyProfileCorrections };
