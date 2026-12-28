'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// Demo accounts (seeded only when SEED_ON_START=true). The login endpoint
// arrives in milestone 2; for now submitting validates locally and shows
// the next milestone state, but the form keeps the real field contract.
const DEMO_ACCOUNTS = [
  { label: 'Super Admin', email: 'superadmin@euron.one', password: 'SuperAdmin@123' },
  { label: 'Org Admin', email: 'admin@alpha.test', password: 'Password@123' },
  { label: 'Production Manager', email: 'manager@alpha.test', password: 'Password@123' },
  { label: 'Operator', email: 'operator@alpha.test', password: 'Password@123' },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState(DEMO_ACCOUNTS[1].email);
  const [password, setPassword] = useState(DEMO_ACCOUNTS[1].password);
  const [error, setError] = useState<string | null>(null);

  function fillDemo(account: (typeof DEMO_ACCOUNTS)[number]) {
    setEmail(account.email);
    setPassword(account.password);
    setError(null);
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError('Email and password are required.');
      return;
    }
    if (!DEMO_ACCOUNTS.some((a) => a.email === email && a.password === password)) {
      setError('Invalid credentials. Pick a demo account below.');
      return;
    }
    // Milestone 2 wires POST /auth/login (Bearer JWT). Until then, the
    // form validates locally and routes to the dashboard placeholder.
    router.push('/dashboard');
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-2xl">ManufacturingOS</CardTitle>
          <CardDescription>
            Sign in to your organisation. Accounts are scoped by organisation
            and site on the backend.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full">
              Sign in
            </Button>
          </form>
          <div className="mt-6 space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Demo accounts
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <Button
                  key={account.email}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fillDemo(account)}
                >
                  {account.label}
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
