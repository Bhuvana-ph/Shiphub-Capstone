import FieldShell from "./FieldShell";

type TextAreaFieldProps = {
  id: string;
  label: string;
  hint: string;
  value: string;
  error?: string;
  disabled?: boolean;
  rows?: number;
  onChange: (value: string) => void;
};

export default function TextAreaField({
  id,
  label,
  hint,
  value,
  error,
  disabled = false,
  rows = 4,
  onChange,
}: TextAreaFieldProps) {
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      {(describedBy) => (
        <textarea
          id={id}
          name={id}
          rows={rows}
          disabled={disabled}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FieldShell>
  );
}
