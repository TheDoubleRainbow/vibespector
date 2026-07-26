// Landing page. Server component: no directive, only reachable from the server graph.
import { Card } from "@/components/Card";
import { greet } from "@/lib/cycle-a";
import type { User } from "@/types/user";

const demoUser: User = { id: "1", name: "Ada", email: "ada@example.com" };

export default function HomePage() {
  return (
    <main>
      <h1>{greet(demoUser.name)}</h1>
      <Card title="Welcome" body="A fixture project." />
    </main>
  );
}
