import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { useController, useFormContext } from "react-hook-form";

type Option = {
  value: string;
  label: string;
  hint?: string;
};

interface DropdownProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "name"> {
  name: string;
  label: string;
  options: Option[];
  hint?: string,
  placeholder?: string;
}

export default function Dropdown({
  name,
  label,
  hint,
  options,
  placeholder = "Select option",
  className = "",
}: DropdownProps) {
  const hintId = useId();
  const { control } = useFormContext();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const {
    field,
    fieldState: { error },
  } = useController({ name, control });

  // close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const selectedOption = options.find((opt) => opt.value === field.value);

  const handleSelect = (option: Option) => {
    field.onChange(option.value);
    setOpen(false);
  };

  return (
    <label className={`flex flex-col gap-1 text-xs text-text-dim ${className}`}>
      {label}

      <div ref={ref} className="relative w-full text-sm">
        {/* Button */}
        <button
          type="button"
          aria-describedby={hint ? hintId : undefined}
          onClick={(e) => setOpen((prev) => !prev)}
          className="w-full px-3 py-2 border dark:border-gray-800 rounded bg-surface-raised text-left flex justify-between items-center"
        >
          <span
            className={
              selectedOption ? "text-black dark:text-white" : "text-gray-400"
            }
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>

          <span className="ml-2">▾</span>
        </button>

        {/* Dropdown */}
        {open && (
          <div className="absolute w-full bg-surface-raised border dark:border-gray-800 rounded shadow-md z-50 max-h-60 overflow-auto">
            {options.map((opt) => (
              <div
                key={opt.value}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSelect(opt);
                }}
                className="px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-600 cursor-pointer"
              >
                {opt.label}
              </div>
            ))}
          </div>
        )}
      </div>

      {hint && <span id={hintId} className="text-xs leading-relaxed text-text-muted">{hint}</span>}
      {error && <span className="text-red-500 text-xs">{error.message}</span>}
    </label>
  );
}
