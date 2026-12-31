import type { ReactNode } from "react";

type FieldShellProps = {
  id: string;
  label: string;
  hint: string;
  error?: string;
  children: (describedBy: string) => ReactNode;
};

export default function FieldShell({
  id,
  label,
  hint,
  error,
  children,
}: FieldShellProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hintId, error ? errorId : undefined]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="field-shell">
      <label htmlFor={id}>{label}</label>
      {children(describedBy)}
      <p className="field-hint" id={hintId}>{hint}</p>
      {error && <p className="field-error" id={errorId}>{error}</p>}
    </div>
  );
}
