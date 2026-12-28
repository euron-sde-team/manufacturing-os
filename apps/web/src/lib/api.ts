// Thin API client. Milestone 1 only needs the unauthenticated health
// check; auth (Bearer JWT) lands in milestone 2.
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export async function checkHealth(): Promise<{ status: string }> {
  const res = await fetch(`${API_URL}/health`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`API health check failed: ${res.status}`);
  return (await res.json()) as { status: string };
}
