// A stack's views as its children declare them: `props.title` and `props.icon` on each block.
// A child without them still shows, under its id, so a new slot never disappears.

export function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function slotsOf(stack, fallbackIcon) {
  return (stack?.children ?? []).map((c) => ({
    id: c.id,
    title: c.content?.props?.title ?? titleCase(c.id),
    icon: c.content?.props?.icon ?? fallbackIcon,
    active: stack.active === c.id,
  }));
}

function titleCase(id) {
  return id.replace(/[-_]+/g, " ").replace(/^\w/, (ch) => ch.toUpperCase());
}
