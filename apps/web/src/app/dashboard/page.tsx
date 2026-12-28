import Link from 'next/link';
import { checkHealth } from '@/lib/api';

// Placeholder until milestone 2 ports the v1 dashboard. The health probe
// proves the web and API layers can talk to each other.
export default async function DashboardPage() {
  let health: string = 'unreachable';
  try {
    const res = await checkHealth();
    health = res.status;
  } catch {
    health = 'unreachable';
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-semibold">Dashboard</h1>
      <p className="mt-2 text-muted-foreground">
        Milestone 1 placeholder. API health: <span className="font-medium">{health}</span>
      </p>
      <p className="mt-4">
        <Link className="underline" href="/login">
          Back to sign in
        </Link>
      </p>
    </main>
  );
}
