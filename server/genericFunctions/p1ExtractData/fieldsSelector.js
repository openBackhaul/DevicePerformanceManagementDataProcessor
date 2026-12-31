// Map children represent projections. A null child selects an entire subtree.
const cache = new Map();
const MAX_CACHED_FILTERS = 32;

function compile(source) {
  if (cache.has(source)) return cache.get(source);
  const name = /[a-zA-Z_][\w.-]*(?::[a-zA-Z_][\w.-]*)?/y;
  let index = 0;
  function space() {
    while (index < source.length && /\s/.test(source[index])) index++;
  }

  function selector(parent) {
    space();
    name.lastIndex = index;
    const match = name.exec(source);
    if (!match) throw new SyntaxError("Expected field");
    const key = match[0];
    index = name.lastIndex;
    space();
    const op = source[index];
    if (op !== "(" && op !== "/") {
      parent.set(key, null);
      return;
    }
    index++;
    // Merge repeated paths. A whole-subtree selection dominates narrower ones.
    const children = parent.get(key) ?? new Map();
    if (!parent.has(key)) parent.set(key, children);
    if (op === "/") {
      selector(children);
    } else {
      list(children);
      if (source[index++] !== ")") throw new SyntaxError("Unclosed selection");
      space();
    }
  }

  function list(parent) {
    selector(parent);
    while (source[index] === ";" || source[index] === ",") {
      index++;
      selector(parent);
    }
  }

  const root = new Map();
  list(root);
  if (index !== source.length) throw new SyntaxError("Unexpected filter token");
  if (source.length <= 16384) {
    if (cache.size === MAX_CACHED_FILTERS) cache.delete(cache.keys().next().value);
    cache.set(source, root);
  }
  return root;
}

module.exports = { compile };
