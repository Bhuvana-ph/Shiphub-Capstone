import FieldShell from "./FieldShell";

type TextFieldProps = {
  id: string;
  label: string;
  hint: string;
  value: string;
  error?: string;
  disabled?: boolean;
  required?: boolean;
  autoComplete?: string;
  onChange: (value: string) => void;
};

export default function TextField({
  id,
  label,
  hint,
  value,
  error,
  disabled = false,
  required = false,
  autoComplete,
  onChange,
}: TextFieldProps) {
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      {(describedBy) => (
        <input
          id={id}
          name={id}
          type="text"
          value={value}
          required={required}
          disabled={disabled}
          autoComplete={autoComplete}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FieldShell>
  );
}
