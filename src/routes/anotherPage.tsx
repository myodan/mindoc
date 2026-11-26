import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";
import { revalidateLogic, useForm } from "@tanstack/react-form";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, CircleAlert } from "lucide-react";
import { useState } from "react";
import { z } from "zod";

import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../convex/_generated/api";
import * as m from "../paraglide/messages.js";

export const Route = createFileRoute("/anotherPage")({
  component: AnotherPage,
});

function AnotherPage() {
  const username = useQuery(api.users.currentUsername);

  return (
    <main className="bg-muted grid flex-1 place-items-start justify-items-center px-4 py-8 sm:py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle role="heading" aria-level={1}>
            {m.onyx_rose_creek()}
          </CardTitle>
          <CardDescription>{m.pearl_cactus_haze()}</CardDescription>
        </CardHeader>
        <CardContent>
          {username === undefined ? (
            <div role="status">
              <Skeleton className="h-4 w-36" />
              <span className="sr-only">{m.azure_duck_prairie()}</span>
            </div>
          ) : username === null ? (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>{m.lavender_bear_heath()}</AlertDescription>
            </Alert>
          ) : (
            <div className="flex flex-col gap-6">
              <dl className="flex flex-col gap-1">
                <dt className="text-muted-foreground">{m.auth_username()}</dt>
                <dd className="font-medium wrap-anywhere">{username}</dd>
              </dl>
              <ChangePasswordForm username={username} />
            </div>
          )}
        </CardContent>
        <CardFooter>
          <Link to="/" className={buttonVariants({ variant: "outline" })}>
            <ArrowLeft data-icon="inline-start" /> {m.amber_otter_leaf()}
          </Link>
        </CardFooter>
      </Card>
    </main>
  );
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, { error: () => m.pebble_olive_lark() }),
    newPassword: z
      .string()
      .refine((value) => [...value].length >= DEFAULT_MIN_PASSWORD_LENGTH, {
        error: () => m.auth_password_minimum({ length: DEFAULT_MIN_PASSWORD_LENGTH }),
      })
      .refine((value) => !/^\s|\s$/u.test(value), {
        error: () => m.auth_password_whitespace(),
      }),
    confirmPassword: z.string().min(1, { error: () => m.mango_quiet_stone() }),
  })
  .refine(
    ({ newPassword, confirmPassword }) => !confirmPassword || newPassword === confirmPassword,
    {
      path: ["confirmPassword"],
      error: () => m.velvet_cobalt_mole(),
    },
  );

type PasswordError = Extract<
  FunctionReturnType<typeof api.auth.changePassword>,
  { success: false }
>["userError"];

function passwordErrorMessage(error: PasswordError): string {
  switch (error.error) {
    case "NOT_LOGGED_IN":
      return m.slate_lively_gecko();
    case "INVALID_CREDENTIALS":
      return m.dune_amber_crane();
    case "RATE_LIMITED":
      return m.auth_rate_limited();
    case "PASSWORD_TOO_SHORT":
      return m.auth_password_minimum({ length: error.minimumLength });
    case "PASSWORD_TOO_LONG":
      return m.auth_password_maximum({ length: error.maximumLength });
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return m.auth_password_whitespace();
    case "PASSWORD_TOO_COMMON":
      return m.auth_password_common();
  }
}

const passwordFields = [
  { name: "currentPassword", label: m.spruce_mellow_fox, autoComplete: "current-password" },
  { name: "newPassword", label: m.copper_dappled_fern, autoComplete: "new-password" },
  { name: "confirmPassword", label: m.lilac_swift_wren, autoComplete: "new-password" },
] as const;

function ChangePasswordForm({ username }: { username: string }) {
  const changePassword = useMutation(api.auth.changePassword);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string }>();
  const form = useForm({
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: passwordSchema },
    onSubmit: async ({ value, formApi }) => {
      setFeedback(undefined);
      try {
        const result = await changePassword({
          currentPassword: value.currentPassword,
          newPassword: value.newPassword,
        });
        if (!result.success) {
          setFeedback({ type: "error", message: passwordErrorMessage(result.userError) });
          return;
        }
        formApi.reset();
        setFeedback({ type: "success", message: m.hazel_evening_otter() });
      } catch {
        setFeedback({ type: "error", message: m.indigo_drifting_plum() });
      }
    },
  });

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (form.state.isSubmitting) return;
        setFeedback(undefined);
        void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(pending) => (
          <FieldSet disabled={pending}>
            <FieldLegend>{m.poppy_still_heron()}</FieldLegend>
            <input type="hidden" name="username" autoComplete="username" value={username} />
            <FieldGroup>
              {passwordFields.map(({ name, label, autoComplete }) => (
                <form.Field key={name} name={name}>
                  {(field) => {
                    const id = `profile-${name}`;
                    const errors = field.state.meta.errors;
                    const invalid = errors.length > 0;
                    return (
                      <Field data-invalid={invalid || undefined}>
                        <FieldLabel htmlFor={id}>{label()}</FieldLabel>
                        <Input
                          id={id}
                          name={name}
                          type="password"
                          autoComplete={autoComplete}
                          required
                          value={field.state.value}
                          aria-invalid={invalid || undefined}
                          aria-describedby={invalid ? `${id}-error` : undefined}
                          onBlur={field.handleBlur}
                          onChange={(event) => {
                            setFeedback(undefined);
                            field.handleChange(event.currentTarget.value);
                          }}
                        />
                        {invalid && <FieldError id={`${id}-error`} errors={errors} />}
                      </Field>
                    );
                  }}
                </form.Field>
              ))}
              {feedback && (
                <Alert
                  variant={feedback.type === "error" ? "destructive" : "default"}
                  role={feedback.type === "error" ? "alert" : "status"}
                >
                  <AlertDescription>{feedback.message}</AlertDescription>
                </Alert>
              )}
              <Button type="submit" className="self-start">
                {pending && <Spinner aria-hidden="true" data-icon="inline-start" />}
                {pending ? m.rose_sleepy_elk() : m.poppy_still_heron()}
              </Button>
            </FieldGroup>
          </FieldSet>
        )}
      </form.Subscribe>
    </form>
  );
}
