<script lang="ts">
  import type { PositionedEdge } from "../graph/derive.js";
  import { edgeDash, edgeOpacity, edgeStroke } from "../graph/palette.js";

  interface Props {
    item: PositionedEdge;
    hasSelection: boolean;
  }

  const { item, hasSelection }: Props = $props();
</script>

<path
  d={item.path}
  fill="none"
  stroke={edgeStroke(item.relation)}
  stroke-width={item.relation === "none" ? 1 : 1.6}
  stroke-dasharray={edgeDash(item.edge.kind)}
  opacity={edgeOpacity(item.relation, hasSelection)}
  marker-end={item.relation === "none" ? undefined : "url(#vs-arrow)"}
  vector-effect="non-scaling-stroke"
/>
