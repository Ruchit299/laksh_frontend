import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { api, ApiError } from "@/api/client";
import { Button, ErrorPanel, Field, Input } from "@/components/ui";
import { useMe, useSetMe, type Me } from "./session";

const schema = z.object({
  email: z.string().trim().min(3, "Enter your email").email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});
type Form = z.infer<typeof schema>;

export function LoginPage() {
  const { data: me } = useMe();
  const setMe = useSetMe();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  if (me) return <Navigate to={me.user.must_change_password ? "/change-password" : loc.state?.from ?? "/"} replace />;

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const res = await api.post<Me>("/auth/login", v);
      setMe(res);
      nav(res.user.must_change_password ? "/change-password" : loc.state?.from ?? "/", { replace: true });
    } catch (e) {
      setError(e);
    }
  });

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-brand-50 to-slate-100 px-4 py-10">
      <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-lg">
        <div className="mb-6 flex items-center gap-3">
          <img src="/icons/icon.svg" alt="" className="h-10 w-10" />
          <div>
            <h1 className="text-lg font-semibold">Laksh Season-6</h1>
            <p className="text-sm text-slate-500">Staff sign in</p>
          </div>
        </div>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Email" error={formState.errors.email?.message}>
            <Input type="email" autoComplete="username" autoFocus {...register("email")} invalid={!!formState.errors.email} />
          </Field>
          <Field label="Password" error={formState.errors.password?.message}>
            <Input type="password" autoComplete="current-password" {...register("password")} invalid={!!formState.errors.password} />
          </Field>
          {!!error && (
            <ErrorPanel
              error={
                error instanceof ApiError && error.code === "ACCOUNT_LOCKED"
                  ? new ApiError(403, error.code, "Too many failed attempts. The account is locked for 15 minutes.")
                  : error
              }
            />
          )}
          <Button type="submit" className="w-full" loading={formState.isSubmitting}>
            Sign in
          </Button>
          <p className="text-center text-xs text-slate-500">Forgot your password? Ask a Super Admin to reset it.</p>
        </form>
      </div>
    </div>
  );
}
