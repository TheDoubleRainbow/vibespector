<script lang="ts">
  import type { PositionedNode } from "../graph/derive.js";
  import { folderColor, nodeOpacity, truncate } from "../graph/palette.js";

  interface Props {
    item: PositionedNode;
    hasSelection: boolean;
  }

  const { item, hasSelection }: Props = $props();

  const color = $derived(folderColor(item.colorIndex));
  const label = $derived(truncate(item.node.name, item.width));
  /**
   * Fill weight rises with how many modules import this one. Hue already says
   * which folder a file is in, so importance gets the channel hue is not using
   * rather than a second, competing colour.
   */
  const fill = $derived(folderColor(item.colorIndex, item.importers === 0 ? 0.1 : 0.2));
</script>

<g
  data-node-id={item.node.id}
  data-folder={item.node.folder}
  class="graph-node"
  transform="translate({item.x} {item.y})"
  opacity={nodeOpacity(item.relation, hasSelection)}
>
  <rect
    width={item.width}
    height={item.height}
    rx="6"
    {fill}
    stroke={item.relation === "selected" ? "oklch(92% 0.02 265)" : color}
    stroke-width={item.relation === "selected" ? 2 : 1}
    vector-effect="non-scaling-stroke"
  />
  <text
    x={item.width / 2}
    y={item.height / 2}
    text-anchor="middle"
    dominant-baseline="central"
    class="graph-node-label"
    fill="oklch(92% 0.012 265)"
  >
    {label}
  </text>
</g>

<style>
  /* No `transform-box` or `transform-origin` here on purpose. GSAP does its own
     SVG origin maths and writes the result into the `transform` attribute; a CSS
     origin on top of that is applied a second time by the browser, and the node
     flies off the canvas mid-tween. */
  .graph-node {
    cursor: pointer;
  }

  .graph-node-label {
    font-family: var(--font-mono);
    font-size: 12px;
    pointer-events: none;
    user-select: none;
  }
</style>
