// No directive. Imported only from the server graph, so this is a server component.

/** Props for {@link Card}. */
export interface CardProps {
  /** Heading text. */
  title: string;
  /** Body copy. */
  body: string;
  /** Optional footer slot. */
  footer?: string;
}

/**
 * A titled content box.
 *
 * The leading comment on this declaration is what the detail drawer shows as
 * "what does this do", so the extractor has to pick up JSDoc, not just the
 * first `//` line in the file.
 */
export function Card({ title, body, footer }: CardProps) {
  return (
    <article>
      <h2>{title}</h2>
      <p>{body}</p>
      {footer ? <footer>{footer}</footer> : null}
    </article>
  );
}
