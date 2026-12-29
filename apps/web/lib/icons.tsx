import type { SVGAttributes } from "react";

function Icon({ children, className = "h-3.5 w-3.5", ...props }: SVGAttributes<SVGSVGElement>) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
      {children}
    </svg>
  );
}

export function XIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M18 6L6 18M6 6l12 12" />
    </Icon>
  );
}

export function PlusIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function GearIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </Icon>
  );
}

export function DatabaseIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5">
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    </Icon>
  );
}

export function DatabaseIconTall(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5">
      <ellipse cx="12" cy="4" rx="9" ry="3" />
      <path d="M21 4v16c0 1.66-4 3-9 3s-9-1.34-9-3V4" />
      <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
    </Icon>
  );
}

export function RefreshIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M21 2v6h-6M3 12a9 9 0 0 1 15-6.7L21 8M3 22v-6h6M21 12a9 9 0 0 1-15 6.7L3 16" />
    </Icon>
  );
}

export function PlayIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} fill="currentColor" stroke="none">
      <path d="M8 5v14l11-7z" />
    </Icon>
  );
}

export function SpinnerIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <svg className={`h-3.5 w-3.5 animate-spin ${props.className ?? ""}`} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

export function SelectionIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M9 3h-2a1 1 0 00-1 1v16a1 1 0 001 1h2M15 3h2a1 1 0 011 1v16a1 1 0 01-1 1h-2M9 12h6" />
    </Icon>
  );
}

export function SunIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5" className={`h-8 w-8 ${props.className ?? ""}`}>
      <circle cx="12" cy="12" r="5" />
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </Icon>
  );
}

export function MoonIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5" className={`h-8 w-8 ${props.className ?? ""}`}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </Icon>
  );
}

export function SearchIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.35-4.35" />
    </Icon>
  );
}

export function ChevronIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M9 18l6-6-6-6" />
    </Icon>
  );
}

export function SchemaIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5">
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
    </Icon>
  );
}

export function TableIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
    </Icon>
  );
}

export function ViewIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

export function FunctionIcon(props: SVGAttributes<SVGSVGElement>) {
  return (
    <Icon {...props} strokeWidth="1.5">
      <path d="M16 3h-4a4 4 0 00-4 4v14M12 7h8" />
      <path d="M8 17h8" />
    </Icon>
  );
}
