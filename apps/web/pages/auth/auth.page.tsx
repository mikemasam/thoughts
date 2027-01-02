import AccountArtwork from "./AccountArtwork";
import { useState } from "react";
import { Button, Form, Input } from "@/components/form";
import z from "zod";
import WelcomeHeroSection, { primary } from "./WelcomeHeroSection";
import { AuthApi, useAuthState } from "@/state/auth.ctx";

const credentials = z.object({
  email: z.string().trim().min(2, "Enter your email address"),
  password: z.string().min(2, "Enter your password"),
});
const signup = credentials.extend({
  password: z.string().min(4, "Use at least 4 characters"),
  name: z.string().trim().min(2, "Enter your name"),
  confirm_password: z.string(),
}).refine(data => data.password === data.confirm_password, {
  message: "Passwords do not match", path: ["confirm_password"],
});

export default function AuthScreen() {
  const { config: { auth, appname }, loadConfig } = useAuthState();
  const [page, setPage] = useState<"welcome" | "login" | "signup">(
    auth.first_run ? "welcome" : auth.login ? "login" : "signup"
  );
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const creating = page === "signup";
  const blocked = creating && auth.registration_message;
  const submit = async (data: z.infer<typeof credentials>) => {
    if (pending) return;
    setPending(true);
    setError("");
    const res = creating ? await AuthApi.create_account(data) : await AuthApi.login(data);
    if (!res.success) {
      setError(res.message);
      if (creating) await loadConfig();
    }
    setPending(false);
  };
  const brand = (
    <div className="flex items-center gap-2.5 font-semibold text-xl tracking-tight">
      <span className="material-symbols-outlined rounded-xl bg-blue-600 p-2 text-white" aria-hidden>cognition</span>
      {appname}
    </div>
  );

  if (page === "welcome") {
    return (
      <main className="flex min-h-screen flex-col bg-surface text-text px-6 py-8 md:px-[8vw]">
        <header className="mx-auto w-full max-w-5xl">{brand}</header>
        <div className="flex flex-1 items-center justify-center py-10">
          <WelcomeHeroSection start={() => setPage("signup")} />
        </div>
      </main>
    );
  }

  return (
    <main className="grid min-h-screen bg-surface text-text md:grid-cols-2">
      <AccountArtwork appname={appname} />
      <div className="flex items-center justify-center px-6 py-9 lg:px-12">
        <section className="w-full max-w-[26rem]">
          {brand}
          <h1 className="mt-9 text-3xl font-semibold tracking-tight lg:text-4xl">
            {creating ? "Create a local account" : "Welcome back"}
          </h1>
          {blocked ? (
            <p role="status" className="my-6 rounded-xl border border-border bg-surface-raised p-5 text-sm leading-6 break-words">{blocked}</p>
          ) : !auth.login && !auth.create_account ? (
            <p className="mt-4">Sign-in and registration are disabled.</p>
          ) : (
            <>
              <p className="mt-3 mb-7 text-sm leading-6 text-text-muted">
                {creating
                  ? `Choose a password for ${appname}. You’ll enter your PostgreSQL credentials in the next step.`
                  : `Sign in with your local ${appname} account to continue.`}
              </p>
              <Form key={page} schema={creating ? signup : credentials}
                defaultValues={{ name: "", email: creating ? "" : AuthApi.getLastLoginEmail(), password: "", confirm_password: "" }}
                onSubmit={submit}
                className="flex flex-col gap-5 [&_label>span:first-child]:font-sans [&_label>span:first-child]:text-sm [&_label>span:first-child]:font-medium [&_label>span:first-child]:normal-case [&_label>span:first-child]:tracking-normal [&_label>span:first-child]:text-text-secondary [&_label>div]:rounded-lg [&_label>div]:border [&_label>div]:h-12 [&_label>div:focus-within]:shadow-none [&_label>div:focus-within]:ring-3 [&_label>div:focus-within]:ring-accent/15">
                {creating && <Input name="name" label="Name" placeholder="Full name" autoComplete="name" autoFocus />}
                <Input name="email" label="Email" type="email" placeholder="you@example.com" autoComplete="username" autoFocus={!creating} />
                <div className="relative [&_input]:pr-12">
                  <Input name="password" label="Password" placeholder={creating ? "At least 4 characters" : "Enter your password"}
                    type={visible ? "text" : "password"} autoComplete={creating ? "new-password" : "current-password"} />
                  <Button type="button" variant="ghost" className="absolute top-[30px] right-2 size-10 justify-center"
                    title={visible ? "Hide password" : "Show password"} aria-label={visible ? "Hide password" : "Show password"}
                    icon={visible ? "visibility_off" : "visibility"} onClick={() => setVisible(v => !v)} />
                </div>
                {creating && <Input name="confirm_password" label="Confirm password" placeholder="Repeat your password" type={visible ? "text" : "password"} autoComplete="new-password" />}
                {error && <p role="alert" className="text-sm text-error">{error}</p>}
                <Button type="submit" disabled={pending} className={primary + " mt-1 h-12"}>
                  {pending ? "Please wait…" : creating ? "Create account" : "Sign in"}
                  <span className="material-symbols-outlined !text-lg" aria-hidden>arrow_forward</span>
                </Button>
                <p className="flex items-center justify-center gap-2 text-xs text-text-muted">
                  <span className="material-symbols-outlined !text-base" aria-hidden>lock</span>
                  You’ll stay signed in on this device until you log out.
                </p>
              </Form>
            </>
          )}
          {auth.login && auth.create_account && (
            <div className="mt-7 flex flex-wrap items-center justify-center gap-1 border-t border-border pt-6 text-sm text-text-muted">
              {creating ? "Already have an account?" : "New to " + appname + "?"}
              <Button variant="ghost" className="!text-accent !text-sm font-medium hover:underline" disabled={pending}
                onClick={() => { setVisible(false); setError(""); setPage(creating ? "login" : "signup"); }}>
                {creating ? "Sign in" : "Create a local account"}
              </Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
