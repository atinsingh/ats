import { Fragment } from 'react';

/**
 * A headline whose words rise into place one after another. For a first sight of a page, not for
 * screens opened all day: pass `play={false}` there. Styles are `.rise` in tokens.css.
 */
export function RisingWords({
  text,
  play = true,
  from = 0,
}: {
  text: string;
  play?: boolean;
  /** How many words came before, so two lines read as one movement. */
  from?: number;
}) {
  if (!play) return <>{text}</>;
  return (
    <>
      {text.split(' ').map((w, i) => (
        <Fragment key={i}>
          {i ? ' ' : null}
          <span className="rise" style={{ '--i': from + i } as React.CSSProperties}>
            {w}
          </span>
        </Fragment>
      ))}
    </>
  );
}
