import { Widget } from "~/components/Widget";
import { useToggle } from "~/hooks/useToggle";
import { clamp } from "~/utils/math";

export function App() {
  const [open, toggle] = useToggle(true);

  return (
    <main>
      <button onClick={toggle}>{open ? "Hide" : "Show"}</button>
      {open ? <Widget value={clamp(42, 0, 10)} label="Answer" /> : null}
    </main>
  );
}
