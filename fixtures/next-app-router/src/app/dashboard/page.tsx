// Nested page. Pulls in a client component and lazy-loads a heavy one.
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { formatCurrency } from "@/lib/format";

export default async function DashboardPage() {
  // Dynamic import: a real edge, but a lazy one — it is a code-splitting
  // boundary as much as a dependency.
  const { HeavyChart } = await import("@/components/HeavyChart");

  return (
    <section>
      <p>{formatCurrency(1234.5)}</p>
      <HeavyChart points={[1, 2, 3]} />
      <Button label="Refresh" />
      <IconButton icon="gear" label="Settings" />
    </section>
  );
}
