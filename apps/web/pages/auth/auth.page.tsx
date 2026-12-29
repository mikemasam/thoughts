import { useState } from "react";
import Button from "@/components/form/Button";
import { useNotification } from "@/components/notification/notification.ctx";
import { Form, Input } from "@/components/form";
import z from "zod";
import SimpleTab from "@/components/form/SimpleTab";
import WelcomeHeroSection from "./WelcomeHeroSection";
import { AuthApi, useAuthState } from "@/state/auth.ctx";

export default function AuthScreen() {
  const auth = useAuthState();
  const notification = useNotification();
  const [lastLoginEmail] = useState(() => AuthApi.getLastLoginEmail());
  const handle_create_account = async (data: any) => {
    const res = await AuthApi.create_account(data);
    if (!res.success) {
      void auth.loadConfig();
      notification.error(res.message);
      return;
    } else {
      notification.success(res.message);
    }
  };
  const handle_login_account = async (data: any) => {
    const res = await AuthApi.login(data);
    if (!res.success) {
      notification.error(res.message);
      return;
    } else {
      notification.success(res.message);
    }
  };
  const tabs = [
    { label: "Login", key: "login", disabled: !auth.config.auth.login },
    {
      label: "Create Account",
      key: "create-account",
      disabled: !auth.config.auth.create_account,
    },
  ];
  return (
    <div className="min-h-screen flex items-center justify-center bg-surface text-text p-6 md:p-12 selection:bg-accent/30">
      <div className="max-w-7xl w-full grid grid-cols-1 md:grid-cols-12 gap-12">
        <div className="md:col-span-7 flex flex-col gap-6">
          <WelcomeHeroSection />
        </div>
        <div className="md:col-span-5 w-full flex flex-col gap-5">
          <div className="bg-surface-raised/60 dark:bg-surface-raised/40 border border-border/50 rounded-xl p-8 flex flex-col gap-6">
            <div className="text-text-faint text-sm text-center">
              Sign in to access your saved connections and queries.
            </div>
            <SimpleTab tabs={tabs} active="login">
              {(active_key) => (
                <>
                  {active_key == "login" && auth.config.auth.login && (
                    <Form
                      schema={z.object({
                        email: z.string().min(2),
                        password: z.string().min(4),
                      })}
                      defaultValues={{
                        email: lastLoginEmail,
                        password: "",
                      }}
                      onSubmit={handle_login_account}
                      className="flex flex-col gap-4"
                    >
                      <Input name="email" label="Email" type="email" />
                      <Input name="password" label="Password" type="password" />
                      <div className="flex flex-row justify-end">
                        <Button variant="default" type="submit" icon="check">
                          Login
                        </Button>
                      </div>
                    </Form>
                  )}

                  {active_key == "create-account" &&
                    auth.config.auth.create_account && (auth.config.auth.registration_message ? (
                      <p role="status" className="text-sm leading-relaxed break-words">
                        {auth.config.auth.registration_message}
                      </p>
                    ) : (
                      <Form
                        schema={z.object({
                          name: z.string().min(2),
                          email: z.string().min(2),
                          password: z.string().min(4),
                          confirm_password: z.string().min(4),
                        })}
                        defaultValues={{
                          name: "",
                          email: "",
                          password: "",
                          confirm_password: "",
                        }}
                        onSubmit={handle_create_account}
                        className="flex flex-col gap-4"
                      >
                        <Input name="name" label="Name" type="text" />
                        <Input name="email" label="Email" type="email" />
                        <Input
                          name="password"
                          label="Password"
                          type="password"
                        />
                        <Input
                          name="confirm_password"
                          type="password"
                          label="Confirm Password"
                        />
                        <div className="flex flex-row justify-end">
                          <Button variant="default" type="submit" icon="check">
                            Submit
                          </Button>
                        </div>
                      </Form>
                    ))}
                </>
              )}
            </SimpleTab>
          </div>
        </div>
      </div>
    </div>
  );
}
