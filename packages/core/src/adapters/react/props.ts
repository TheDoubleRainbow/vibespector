import {
  Node,
  SyntaxKind,
  type ArrowFunction,
  type FunctionDeclaration,
  type FunctionExpression,
  type InterfaceDeclaration,
  type ParameterDeclaration,
  type PropertySignature,
  type SourceFile,
  type TypeLiteralNode,
  type TypeNode,
} from "ts-morph";
import type { PropInfo, PropsResolution } from "@vibespector/schema";
import { readDoc } from "../../util/docs.js";

export interface ExtractedProps {
  props: PropInfo[];
  resolution: PropsResolution;
}

/** Nothing to say, said honestly. */
const UNRESOLVED: ExtractedProps = { props: [], resolution: "unresolved" };

/**
 * Reads a component's props off its declaration.
 *
 * v1 handles exactly three forms, and that boundary is deliberate rather than
 * unfinished:
 *
 * - an inline type literal on the parameter — `({ points }: { points: number[] })`
 * - a reference to an interface or type alias declared in the same file
 * - the type argument of `FC<Props>` / `FunctionComponent<Props>`, where the
 *   parameter itself carries no annotation
 *
 * Everything else — `ComponentProps<typeof X>`, spreads, HOCs, generics — comes
 * back `unresolved` with an empty list. That is the entire point of
 * {@link PropsResolution} existing. Showing `icon` alone for a component whose
 * real surface is `icon` plus everything `Button` accepts would be worse than
 * admitting the extractor could not work it out: a prop table you have to
 * double-check is a prop table nobody reads.
 *
 * Chasing the rest would mean a type checker, a whole-program build, and the
 * compiler-API rabbit hole PLAN §7 names as the way this milestone fails.
 */
export function extractProps(
  declaration: Node,
  sf: SourceFile,
): ExtractedProps | undefined {
  const fn = functionOf(declaration);
  if (fn === undefined) return undefined;

  const parameter = fn.getParameters()[0];
  const annotation = parameter?.getTypeNode();

  const typeNode = annotation ?? typeArgumentOfComponentAnnotation(declaration);
  if (typeNode === undefined) {
    // A component that takes no parameter genuinely has no props; one whose
    // props we simply cannot see does. `parameter === undefined` separates them.
    return parameter === undefined ? { props: [], resolution: "full" } : UNRESOLVED;
  }

  const members = resolveMembers(typeNode, sf);
  if (members === undefined) return UNRESOLVED;

  const defaults = defaultsOf(parameter);
  return {
    resolution: "full",
    props: members.map((member) => toPropInfo(member, defaults)),
  };
}

/**
 * The type node describing the props, or `undefined` if it is not local.
 *
 * Resolution stays inside the file on purpose. Following a type import means
 * resolving modules and then merging declarations across files, which is a type
 * checker — and a half-built one produces prop lists that are subtly wrong,
 * which is strictly worse than a prop list that says it does not know.
 */
function resolveMembers(
  typeNode: TypeNode,
  sf: SourceFile,
): PropertySignature[] | undefined {
  if (Node.isTypeLiteral(typeNode)) return membersOf(typeNode);

  if (Node.isTypeReference(typeNode)) {
    const name = typeNode.getTypeName().getText();
    // A generic reference such as `Props<T>` is a shape we cannot flatten.
    if (typeNode.getTypeArguments().length > 0) return undefined;
    return membersOfLocal(name, sf);
  }

  // An intersection resolves only if every arm does. `ComponentProps<typeof
  // Button> & { icon: string }` therefore comes back unresolved rather than as
  // the one prop we happened to be able to read.
  if (Node.isIntersectionTypeNode(typeNode)) {
    const all: PropertySignature[] = [];
    for (const arm of typeNode.getTypeNodes()) {
      const resolved = resolveMembers(arm, sf);
      if (resolved === undefined) return undefined;
      all.push(...resolved);
    }
    return all;
  }

  return undefined;
}

function membersOfLocal(name: string, sf: SourceFile): PropertySignature[] | undefined {
  const iface = sf.getInterface(name);
  if (iface !== undefined) return membersOfInterface(iface);

  const alias = sf.getTypeAlias(name);
  if (alias === undefined) return undefined;

  const aliased = alias.getTypeNode();
  return aliased === undefined ? undefined : resolveMembers(aliased, sf);
}

/**
 * An interface's own properties plus those of any local interface it extends.
 *
 * `extends` clauses pointing outside the file make the whole thing unresolved,
 * for the same reason an unreadable intersection arm does.
 */
function membersOfInterface(iface: InterfaceDeclaration): PropertySignature[] | undefined {
  const members = membersOf(iface);

  for (const base of iface.getExtends()) {
    const sf = iface.getSourceFile();
    const inherited = membersOfLocal(base.getExpression().getText(), sf);
    if (inherited === undefined) return undefined;
    members.push(...inherited);
  }

  return members;
}

function membersOf(
  container: InterfaceDeclaration | TypeLiteralNode,
): PropertySignature[] {
  return container.getMembers().filter((member): member is PropertySignature =>
    Node.isPropertySignature(member),
  );
}

/**
 * The `Props` in `const X: FC<Props> = ...`.
 *
 * This form is common enough to be worth handling on its own: the props are
 * nowhere near the destructured parameter, so an extractor that only reads
 * parameter annotations returns nothing at all for it.
 */
function typeArgumentOfComponentAnnotation(declaration: Node): TypeNode | undefined {
  if (!Node.isVariableDeclaration(declaration)) return undefined;

  const annotation = declaration.getTypeNode();
  if (annotation === undefined || !Node.isTypeReference(annotation)) return undefined;

  // `React.FC` and a bare `FC` are the same declaration reached two ways.
  const name = annotation.getTypeName().getText().split(".").pop() ?? "";
  if (!COMPONENT_TYPES.has(name)) return undefined;

  return annotation.getTypeArguments()[0];
}

const COMPONENT_TYPES = new Set([
  "FC",
  "FunctionComponent",
  "VFC",
  "VoidFunctionComponent",
]);

/**
 * Default values, read from the destructuring pattern rather than the type.
 *
 * `variant = "primary"` lives in the parameter's binding pattern and nowhere
 * else — the type only says `variant?: "primary" | "ghost"`. Getting it right
 * is what makes the prop table answer "what happens if I leave this out?".
 */
function defaultsOf(parameter: ParameterDeclaration | undefined): Map<string, string> {
  const defaults = new Map<string, string>();
  const binding = parameter?.getNameNode();
  if (binding === undefined || !Node.isObjectBindingPattern(binding)) return defaults;

  for (const element of binding.getElements()) {
    const initializer = element.getInitializer();
    if (initializer === undefined) continue;
    const name = element.getPropertyNameNode()?.getText() ?? element.getName();
    defaults.set(name, initializer.getText());
  }

  return defaults;
}

function toPropInfo(
  member: PropertySignature,
  defaults: ReadonlyMap<string, string>,
): PropInfo {
  const name = member.getName();
  const type = member.getTypeNode()?.getText() ?? "unknown";
  const doc = readDoc(member);
  const defaultValue = defaults.get(name);

  return {
    name,
    // A structural type printed in full can be hundreds of characters and would
    // blow out the table it is rendered into; the head of it still identifies
    // the shape.
    type: type.length > 120 ? `${type.slice(0, 119)}…` : type,
    optional: member.hasQuestionToken(),
    ...(defaultValue === undefined ? {} : { defaultValue }),
    ...(doc === undefined ? {} : { doc }),
  };
}

/** The callable behind a declaration, whichever of the three ways it was written. */
export function functionOf(
  declaration: Node,
): FunctionDeclaration | ArrowFunction | FunctionExpression | undefined {
  if (Node.isFunctionDeclaration(declaration)) return declaration;

  if (Node.isVariableDeclaration(declaration)) {
    const initializer = declaration.getInitializer();
    if (initializer === undefined) return undefined;
    if (Node.isArrowFunction(initializer) || Node.isFunctionExpression(initializer)) {
      return initializer;
    }
  }

  return undefined;
}

/**
 * Whether a declaration is a React component.
 *
 * A capital letter is necessary but nowhere near sufficient — `MAX_RETRIES` has
 * one too. The declaration also has to be callable and either return JSX or be
 * annotated as a component type, which is exactly what React itself requires.
 */
export function isComponentDeclaration(declaration: Node): boolean {
  const name = nameOfDeclaration(declaration);
  if (name === undefined || !/^[A-Z]/.test(name)) return false;

  if (typeArgumentOfComponentAnnotation(declaration) !== undefined) return true;

  const fn = functionOf(declaration);
  if (fn === undefined) return false;
  if (annotatedAsComponent(declaration)) return true;

  return returnsJsx(fn);
}

function annotatedAsComponent(declaration: Node): boolean {
  if (!Node.isVariableDeclaration(declaration)) return false;
  const annotation = declaration.getTypeNode();
  if (annotation === undefined || !Node.isTypeReference(annotation)) return false;
  const name = annotation.getTypeName().getText().split(".").pop() ?? "";
  return COMPONENT_TYPES.has(name);
}

function returnsJsx(fn: FunctionDeclaration | ArrowFunction | FunctionExpression): boolean {
  const body = fn.getBody();
  if (body === undefined) {
    return false;
  }

  // A concise arrow body — `() => <div />` — is the expression itself.
  if (!Node.isBlock(body)) return isJsx(body);

  for (const statement of body.getDescendantsOfKind(SyntaxKind.ReturnStatement)) {
    const expression = statement.getExpression();
    if (expression !== undefined && isJsx(expression)) return true;
  }
  return false;
}

function isJsx(node: Node): boolean {
  if (
    Node.isJsxElement(node) ||
    Node.isJsxSelfClosingElement(node) ||
    Node.isJsxFragment(node)
  ) {
    return true;
  }
  // `cond ? <A /> : null` and `(<div />)` are both still returning JSX.
  if (Node.isParenthesizedExpression(node)) return isJsx(node.getExpression());
  if (Node.isConditionalExpression(node)) {
    return isJsx(node.getWhenTrue()) || isJsx(node.getWhenFalse());
  }
  return false;
}

export function nameOfDeclaration(declaration: Node): string | undefined {
  if (Node.isVariableDeclaration(declaration)) return declaration.getName();
  if (
    Node.isFunctionDeclaration(declaration) ||
    Node.isClassDeclaration(declaration) ||
    Node.isInterfaceDeclaration(declaration) ||
    Node.isTypeAliasDeclaration(declaration) ||
    Node.isEnumDeclaration(declaration)
  ) {
    return declaration.getName();
  }
  return undefined;
}
