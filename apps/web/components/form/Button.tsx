import { type ButtonHTMLAttributes } from "react";

const variants = {
  default:
    "flex flex-row gap-2 items-center rounded border border-border px-2 py-1.5 text-sm text-text bg-surface hover:bg-surface-hover active:bg-surface-overlay",
  tab: "flex items-center gap-1.5 self-stretch px-2 py-2 text-xs text-text-muted hover:bg-surface-hover hover:text-text-dim",
  icon: "rounded border border-border/20 bg-surface dark:bg-gray-900 text-text-muted hover:bg-surface-hover hover:text-text-dim",
  ghost:
    "flex flex-row gap-2 items-center rounded px-1 text-xs text-text-muted hover:text-text-dim",
};
const colors = {
  default: "",
  danger: "!text-red-600 border-red-600/20",
  success: "!text-green-600 border-green-600/20",
};

type Variant = keyof typeof variants;
type Colors = keyof typeof colors;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: any;
  label?: string;
  color?: Colors;
}

export default function Button({
  variant = "default",
  color = "default",
  icon,
  className = "",
  label,
  ...props
}: ButtonProps) {
  if (!props.title) props.title = label;
  return (
    <button
      {...props}
      className={`cursor-pointer disabled:opacity-40 disabled:pointer-events-none disabled:!text-gray-300 transition-colors duration-150 ${variants[variant]} ${className} ${colors[color]}`}
    >
      {icon != undefined && (
        <span className="material-symbols-outlined !text-xl px-0.5 !text-inherit">
          {icon}
        </span>
      )}

      {label != undefined && label}
      {props.children}
    </button>
  );
}
