import { type FormHTMLAttributes } from "react";
import { useForm, FormProvider, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { type z } from "zod";

type AnyZodSchema = z.ZodType<any, any, any>;

interface FormProps
  extends Omit<FormHTMLAttributes<HTMLFormElement>, "onSubmit"> {
  schema: AnyZodSchema;
  defaultValues: Record<string, unknown>;
  onSubmit: (data: any, form: UseFormReturn) => void;
  children: React.ReactNode | any;
}

export default function Form({
  schema,
  defaultValues,
  onSubmit,
  children,
  className = "",
  ...props
}: FormProps) {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const handleSubmit = (data: any) => {
    onSubmit(data, form);
    //form.reset();
  };

  console.log(children)
  return (
    <FormProvider {...form}>
      <form
        onSubmit={form.handleSubmit(handleSubmit)}
        {...props}
        className={className}
      >
        {typeof children == "function" ? children(form) : children}
      </form>
    </FormProvider>
  );
}
