const { GLOBAL_CLASS, LOCAL_CLASS } = require("onf-core-model-ap/applicationPattern/onfModel/constants/OnfAttributes");
const { compile } = require("./fieldsSelector");
const errors = require("./ErrorsEnum");

const identifiers = [GLOBAL_CLASS.UUID, LOCAL_CLASS.LOCAL_ID, "localId"];
const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const corePrefix = /^core-model-\d+-\d+:/;
const wrapper = /^core-model-\d+-\d+:control-construct$/;

function put(target, key, value) {
  if (key === "__proto__") {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    target[key] = value;
  }
}

// Only descend into branches selected by the filter. Even complete selections
// get independent objects so consumers can safely modify their output.
function copy(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(copy);
  const result = {};
  for (const key of Object.keys(value)) put(result, key, copy(value[key]));
  return result;
}

function project(value, fields) {
  if (value === null || typeof value !== "object") return undefined;
  if (Array.isArray(value)) {
    const matches = [];
    for (const item of value) {
      const match = project(item, fields);
      if (match !== undefined) matches.push(match);
    }
    return matches.length ? matches : undefined;
  }

  let result;
  for (const [name, children] of fields) {
    const key = owns(value, name) ? name : name.replace(corePrefix, "");
    if (!owns(value, key)) continue;
    const selected = children === null ? copy(value[key]) : project(value[key], children);
    if (selected === undefined) continue;
    if (!result) result = {};
    put(result, key, selected);
  }
  // An identifier by itself must not make an unmatched list entry survive.
  if (result) {
    for (const key of identifiers) {
      if (owns(value, key) && !owns(result, key)) put(result, key, copy(value[key]));
    }
  }
  return result;
}

async function run(request) {
  try {
    if (!request || typeof request !== "object" || Array.isArray(request)) return errors.GENERAL_ERROR;
    const data = request["data-structure"] ?? request.dataStructure;
    const filter = request["fields-filter-string"] ?? request.fieldsFilterString;
    if (data == null) return errors.DATA_STRUCTURE_NOT_PROVIDED;
    if (typeof data !== "object" || Array.isArray(data)) return errors.DATA_STRUCTURE_INVALID;
    if (filter == null) return errors.FIELDS_FILTER_STRING_NOT_PROVIDED;
    if (typeof filter !== "string" || !filter.trim()) return errors.FIELDS_FILTER_STRING_INVALID;

    let fields;
    try {
      fields = compile(filter);
    } catch {
      return errors.FIELDS_FILTER_STRING_INVALID;
    }
    const root = Object.keys(data).find(key => wrapper.test(key));
    if (root && !fields.has(root)) fields = new Map([[root, fields]]);
    const result = project(data, fields);
    return result ? { "filtered-data-structure": result } : errors.FILTERED_DATA_STRUCTURE_COULD_NOT_BE_PROVIDED;
  } catch {
    return errors.GENERAL_ERROR;
  }
}

module.exports = { run };
