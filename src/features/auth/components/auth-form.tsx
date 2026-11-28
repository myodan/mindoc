import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from "@convex-dev/auth/methods/username-password/react";
import type {
  SignInWithUsernamePasswordResult,
  SignUpWithUsernamePasswordResult,
} from "@convex-dev/auth/methods/username-password/react";
import { CircleAlert, MessagesSquare } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";

import { api } from "../../../../convex/_generated/api.js";
import * as m from "../../../paraglide/messages.js";

type AuthError = Extract<
  SignInWithUsernamePasswordResult | SignUpWithUsernamePasswordResult,
  { status: "error" }
>["userError"];

function errorMessage(error: AuthError): string {
  switch (error.error) {
    case "USER_NOT_FOUND":
    case "INVALID_CREDENTIALS":
      return m.auth_invalid_credentials();
    case "RATE_LIMITED":
      return m.auth_rate_limited();
    case "USERNAME_TAKEN":
      return m.auth_username_taken();
    case "USERNAME_TOO_SHORT":
      return m.auth_username_minimum({ length: error.minimumLength });
    case "USERNAME_TOO_LONG":
      return m.auth_username_maximum({ length: error.maximumLength });
    case "USERNAME_HAS_SURROUNDING_WHITESPACE":
      return m.auth_username_whitespace();
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return m.auth_username_characters();
    case "PASSWORD_TOO_SHORT":
      return m.auth_password_minimum({ length: error.minimumLength });
    case "PASSWORD_TOO_LONG":
      return m.auth_password_maximum({ length: error.maximumLength });
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return m.auth_password_whitespace();
    case "PASSWORD_TOO_COMMON":
      return m.auth_password_common();
    case "OTHER_ERROR":
      return m.auth_failed();
    default:
      error satisfies never;
      return m.auth_failed();
  }
}

export function AuthForm() {
  const { signIn, pending: signingIn } = useSignInWithUsernamePassword(api.auth);
  const { signUp, pending: signingUp } = useSignUpWithUsernamePassword(api.auth);
  const [isSignUp, setIsSignUp] = useState(false);
  const [error, setError] = useState<string>();
  const pending = signingIn || signingUp;
  const title = isSignUp ? m.auth_create() : m.auth_sign_in();

  return (
    <main className="grid min-h-dvh place-items-center bg-muted px-4 pt-16 pb-8">
      <div className="flex w-full max-w-sm flex-col gap-4">
        <p className="flex items-center justify-center gap-2 text-sm font-semibold">
          <MessagesSquare aria-hidden="true" className="size-4" /> Mindoc
        </p>
        <form
          method="post"
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            const data = new FormData(event.currentTarget);
            const username = data.get("username");
            const password = data.get("password");
            if (typeof username !== "string" || typeof password !== "string") return;
            setError(undefined);
            const result = await (isSignUp ? signUp : signIn)({ username, password });
            if (result.status === "error") setError(errorMessage(result.userError));
          }}
        >
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={1}>
                {title}
              </CardTitle>
              <CardDescription>
                {isSignUp ? m.auth_create_description() : m.auth_sign_in_description()}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup className="gap-4">
                <Field data-disabled={pending}>
                  <FieldLabel htmlFor="username">{m.auth_username()}</FieldLabel>
                  <Input
                    id="username"
                    name="username"
                    autoComplete="username"
                    required
                    disabled={pending}
                  />
                </Field>
                <Field data-disabled={pending}>
                  <FieldLabel htmlFor="password">{m.auth_password()}</FieldLabel>
                  <Input
                    key={isSignUp ? "new" : "current"}
                    id="password"
                    name="password"
                    type="password"
                    autoComplete={isSignUp ? "new-password" : "current-password"}
                    minLength={isSignUp ? DEFAULT_MIN_PASSWORD_LENGTH : undefined}
                    aria-describedby={isSignUp ? "password-requirements" : undefined}
                    required
                    disabled={pending}
                  />
                  {isSignUp && (
                    <FieldDescription id="password-requirements">
                      {m.auth_password_minimum({ length: DEFAULT_MIN_PASSWORD_LENGTH })}
                    </FieldDescription>
                  )}
                </Field>
                {error && (
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
                <Button type="submit" disabled={pending}>
                  {pending && <Spinner data-icon="inline-start" aria-hidden="true" />}
                  {pending ? m.auth_pending() : title}
                </Button>
              </FieldGroup>
            </CardContent>
            <CardFooter className="justify-center">
              <Button
                type="button"
                variant="link"
                disabled={pending}
                onClick={() => {
                  setIsSignUp(!isSignUp);
                  setError(undefined);
                }}
              >
                {isSignUp ? m.auth_back() : m.auth_create_instead()}
              </Button>
            </CardFooter>
          </Card>
        </form>
      </div>
    </main>
  );
}
