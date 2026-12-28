'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { clearStoredToken, getMe, getStoredToken, type AuthUser } from '@/lib/api';

// Protected: no stored token means straight back to /login. With a token,
// the API confirms the session (GET /auth/me) before anything is shown.
export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace('/login');
      return;
    }
    getMe(token)
      .then(setUser)
      .catch(() => {
        clearStoredToken();
        setFailed(true);
        router.replace('/login');
      });
  }, [router]);

  function signOut() {
    clearStoredToken();
    router.push('/login');
  }

  if (failed) return null;
  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen max-w-4xl items-center px-4">
        <p className="text-muted-foreground">Checking your session…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Dashboard</h1>
          <p className="mt-2 text-muted-foreground">
            Signed in as {user.name} ({user.email}), role {user.role}.
          </p>
        </div>
        <Button variant="outline" onClick={signOut}>
          Sign out
        </Button>
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Session</CardTitle>
          <CardDescription>Organization and site scope enforced by the API.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p>
            Organization: <span className="font-medium">{user.orgId ?? 'Platform (Super Admin)'}</span>
          </p>
          <p>
            Accessible sites:{' '}
            <span className="font-medium">
              {user.siteIds.length === 0 ? 'All sites in your organization' : user.siteIds.join(', ')}
            </span>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
