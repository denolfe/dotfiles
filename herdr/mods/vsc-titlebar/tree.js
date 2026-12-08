// The layout tree as layout() gives it: finding nodes and placing the bottom panel over the work column.

const MIN_ABOVE = 200;

export function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/**
 * Where the bottom panel floats: the work column's last `height` px, in window pixels.
 * It floats rather than docks so the main terminal keeps its size and never redraws.
 * Null when the tree is not the vsc frame (root column, `body` row, `sidebar`, `panel`) or no window yet.
 */
export function bottomRect({ tree, viewport, height }) {
  if (!viewport || !tree?.children) return null;
  const at = tree.children.findIndex((c) => c.id === "body");
  if (at < 0) return null;
  const body = tree.children[at];
  const above = pxSum(tree.children.slice(0, at));
  const below = pxSum(tree.children.slice(at + 1));
  const [padY, padX] = padding(body.padding);
  const gap = body.gap ?? 0;
  const side = (id) => {
    const node = findNode(body, id);
    return node && !node.hidden ? (node.size?.px ?? 0) + gap : 0;
  };
  const x = padX + side("sidebar");
  const width = viewport.width - padX - side("panel") - x;
  const bottom = viewport.height - below - padY;
  const room = bottom - above - padY - MIN_ABOVE;
  const h = Math.max(0, Math.min(height, room));
  return { x, y: bottom - h, width, height: h };
}

export function sameRect(a, b) {
  return Boolean(a && b) && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** The floating panel's contents: the vsc-bottom head over the quick terminal. */
export function bottomLayout(address) {
  return {
    id: "bottom", type: "column", children: [
      { id: "bottom-head", type: "block", size: { px: 32 }, content: { mod: "vsc-bottom" } },
      { id: "quick", type: "block", content: { terminal: address } },
    ],
  };
}

function pxSum(nodes) {
  return nodes.reduce((sum, n) => sum + (n.hidden ? 0 : (n.size?.px ?? 0)), 0);
}

function padding(value) {
  if (Array.isArray(value)) return [value[0] ?? 0, value[1] ?? value[0] ?? 0];
  return [value ?? 0, value ?? 0];
}
