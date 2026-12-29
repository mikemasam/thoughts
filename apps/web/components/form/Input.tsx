import { useId, type InputHTMLAttributes } from "react";
import { useController, useFormContext } from "react-hook-form";

interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "name"> {
  name: string;
  label: string;
  hint?: string;
  icon?: string; // Support for prefix icons
}

export default function Input({
  name,
  label,
  hint,
  icon,
  className = "",
  ...props
}: InputProps) {
  const hintId = useId();
  const { control } = useFormContext();
  const {
    field,
    fieldState: { error },
  } = useController({ name, control });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (props.type === "number") {
      field.onChange(e.target.value === "" ? "" : Number(e.target.value));
    } else {
      field.onChange(e.target.value);
    }
  };

  return (
    <label
      className={`flex flex-col gap-1.5 text-xs text-text-dim ${className}`}
    >
      {/* Techno-Brutalist Monospaced Label */}
      <span className="text-[10px] font-mono font-black uppercase tracking-[0.15em] text-text-dim/80 select-none">
        {label}
      </span>

      {/* Pure Square, Thick-Bordered Input Block with Hard Shadow */}
      <div
        className={`relative flex items-stretch w-full rounded-none border-2 bg-surface-raised transition-all duration-150 h-10.5
          ${
            error
              ? "border-error focus-within:border-error focus-within:shadow-[3px_3px_0px_0px_rgba(255,59,48,1)]"
              : "border-border/60 hover:border-text-dim/80 focus-within:border-accent focus-within:shadow-[3px_3px_0px_0px_rgba(0,122,255,1)] dark:focus-within:shadow-[3px_3px_0px_0px_rgba(88,166,255,1)]"
          }
        `}
      >
        {/* Radical Left Icon: Solid square block with inherited border */}
        {icon && (
          <div className="flex items-center justify-center w-10 border-r-2 border-inherit bg-surface/40 text-text-dim/80 flex-shrink-0 select-none">
            <span className="material-symbols-outlined text-[18px]">
              {icon}
            </span>
          </div>
        )}

        <input
          {...field}
          value={field.value ?? ""}
          onChange={handleChange}
          {...props}
          aria-describedby={[props["aria-describedby"], hint ? hintId : undefined].filter(Boolean).join(" ") || undefined}
          className="w-full rounded-none bg-transparent px-3 py-2 text-sm text-text outline-none border-none font-sans"
        />
      </div>

      {hint && <span id={hintId} className="text-xs leading-relaxed text-text-muted">{hint}</span>}

      {/* Modern Brutalist Error Msg */}
      {error && (
        <span className="text-[10px] font-mono font-bold uppercase tracking-wide text-error flex items-center gap-1.5 mt-1 select-none">
          <span className="material-symbols-outlined text-sm">warning</span>
          {error.message}
        </span>
      )}
    </label>
  );
}
