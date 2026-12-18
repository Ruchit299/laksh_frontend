import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { api } from "@/api/client";
import { toast } from "@/components/overlays";
import { Button, Card, ErrorPanel, Field, Input } from "@/components/ui";
import { useMe, useSetMe, type Me } from "./session";

const schema = z
  .object({
    current_password: z.string().min(1, "Required"),
    new_password: z.string().min(10, "At least 10 characters").refine((v) => v.trim() === v, "No leading/trailing spaces"),
    confirm: z.string(),
  })
  .refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "Passwords do not match" })
  .refine((v) => v.new_password !== v.current_password, { path: ["new_password"], message: "Must differ from the current password" });
type Form = z.infer<typeof schema>;

export function ChangePasswordPage() {
  const { data: me } = useMe();
  const setMe = useSetMe();
  const nav = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema) });
  const forced = me?.user.must_change_password;

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const res = await api.post<Me>("/auth/change-password", { current_password: v.current_password, new_password: v.new_password });
      setMe(res);
      toast.success("Password changed");
      nav("/", { replace: true });
    } catch (e) {
      setError(e);
    }
  });

  return (
    <div className="mx-auto max-w-md py-6">
      <Card title={forced ? "Set a new password to continue" : "Change password"}>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label={forced ? "Temporary password" : "Current password"} error={formState.errors.current_password?.message}>
            <Input type="password" autoComplete="current-password" {...register("current_password")} />
          </Field>
          <Field label="New password" hint="At least 10 characters" error={formState.errors.new_password?.message}>
            <Input type="password" autoComplete="new-password" {...register("new_password")} />
          </Field>
          <Field label="Repeat new password" error={formState.errors.confirm?.message}>
            <Input type="password" autoComplete="new-password" {...register("confirm")} />
          </Field>
          {!!error && <ErrorPanel error={error} />}
          <Button type="submit" loading={formState.isSubmitting}>
            Change password
          </Button>
        </form>
      </Card>
    </div>
  );
}
