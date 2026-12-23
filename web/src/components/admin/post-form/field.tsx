type FieldProps = {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  error?: string;
  errorId?: string;
};

export function Field({ label, htmlFor, children, error, errorId }: FieldProps) {
  return (
    <div className="grid content-start gap-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-semibold text-primary">
          {label}
        </label>
      ) : (
        <div className="text-sm font-semibold text-primary">{label}</div>
      )}
      {children}
      {error ? (
        <p id={errorId} className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
