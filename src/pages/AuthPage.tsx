import { useState } from 'react';
import { Recycle, Mail, Lock, ChevronRight } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { Spinner } from '@/components/ui/Common';

export function AuthPage() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error } = await signIn(email, password);
    if (error) setError(error);
    setLoading(false);
  }

  return (
    <div className="min-h-screen flex">
      {/* Left panel - branding */}
      <div className="hidden lg:flex lg:w-1/2 bg-slate-900 relative overflow-hidden">
        <div className="absolute inset-0 opacity-5" style={{
          backgroundImage: 'radial-gradient(circle at 25% 25%, white 1px, transparent 1px), radial-gradient(circle at 75% 75%, white 1px, transparent 1px)',
          backgroundSize: '50px 50px',
        }} />
        <div className="relative z-10 flex flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/20 rounded-xl">
              <Recycle className="text-emerald-400" size={28} />
            </div>
            <span className="text-xl font-bold">ScrapFlow</span>
          </div>
          <div className="space-y-6">
            <h1 className="text-4xl font-bold leading-tight">
              Manage your scrap<br />collection with precision
            </h1>
            <p className="text-lg text-slate-300 max-w-md">
              From supplier requests to vehicle dispatch, weighing, cost calculation,
              and stock management — all in one place.
            </p>
            <div className="space-y-3 pt-4">
              {[
                'Track supplier requests end-to-end',
                'Dual weighing with short, return & dust tracking',
                'Real-time stock and production usage',
              ].map((feature) => (
                <div key={feature} className="flex items-center gap-3 text-slate-300">
                  <ChevronRight size={18} className="text-emerald-400" />
                  <span>{feature}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-sm text-slate-400">Scrap Management System</p>
        </div>
      </div>

      {/* Right panel - login form */}
      <div className="flex-1 flex items-center justify-center p-8 bg-slate-50">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="p-2 bg-slate-900 rounded-lg">
              <Recycle className="text-emerald-400" size={22} />
            </div>
            <span className="text-lg font-bold text-slate-900">ScrapFlow</span>
          </div>

          <div className="mb-8">
            <h2 className="text-2xl font-bold text-slate-900">Welcome back</h2>
            <p className="text-slate-500 mt-1">Sign in to your account to continue</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                {error}
              </div>
            )}

            <Field label="Email address">
              <div className="relative">
                <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="your@email.com"
                  className="pl-9"
                  required
                  autoFocus
                />
              </div>
            </Field>

            <Field label="Password">
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Your password"
                  className="pl-9"
                  required
                />
              </div>
            </Field>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Spinner size={18} /> : 'Sign In'}
            </Button>
          </form>

          <p className="text-center text-xs text-slate-400 mt-6">
            Account access is managed by your administrator
          </p>
        </div>
      </div>
    </div>
  );
}
