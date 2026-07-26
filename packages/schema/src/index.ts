export { SNAPSHOT_VERSION, type SnapshotVersion } from "./version.js";

export {
  nodeKindSchema,
  runtimeEnvSchema,
  propInfoSchema,
  propsResolutionSchema,
  symbolKindSchema,
  symbolInfoSchema,
  nodeMetricsSchema,
  nodeGitInfoSchema,
  entryPointSchema,
  graphNodeSchema,
  type NodeKind,
  type RuntimeEnv,
  type PropInfo,
  type PropsResolution,
  type SymbolKind,
  type SymbolInfo,
  type NodeMetrics,
  type NodeGitInfo,
  type EntryPoint,
  type GraphNode,
} from "./node.js";

export {
  edgeKindSchema,
  graphEdgeSchema,
  type EdgeKind,
  type GraphEdge,
} from "./edge.js";

export {
  issueTypeSchema,
  severitySchema,
  issueSchema,
  type IssueType,
  type Severity,
  type Issue,
} from "./issue.js";

export {
  groupKindSchema,
  groupSchema,
  type GroupKind,
  type Group,
} from "./group.js";

export {
  gitStatusSchema,
  gitModeSchema,
  changedFileSchema,
  coChangePairSchema,
  gitContextSchema,
  type GitStatus,
  type GitMode,
  type ChangedFile,
  type CoChangePair,
  type GitContext,
} from "./git.js";

export {
  layoutNodeSchema,
  layoutEngineSchema,
  layoutSchema,
  type LayoutNode,
  type LayoutEngine,
  type Layout,
} from "./layout.js";

export { stageReportSchema, type StageReport } from "./stage.js";

export {
  projectInfoSchema,
  detectedFrameworkSchema,
  snapshotStatsSchema,
  snapshotSchema,
  type ProjectInfo,
  type DetectedFramework,
  type SnapshotStats,
  type Snapshot,
  type SnapshotInput,
} from "./snapshot.js";

export {
  parseSnapshot,
  safeParseSnapshot,
  SnapshotParseError,
  SnapshotVersionError,
  type SnapshotParseResult,
} from "./parse.js";

export {
  createNodeId,
  createEdgeId,
  createIssueId,
  createGroupId,
  toPosix,
  folderOf,
  nameOf,
  extOf,
} from "./ids.js";
