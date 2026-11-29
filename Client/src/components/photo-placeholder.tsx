export function PhotoPlaceholder({
  label,
  className = "",
}: {
  label: string;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={`flex items-center justify-center rounded-lg bg-zinc-300 p-4 text-center text-sm font-medium text-zinc-600 ${className}`}
    >
      {label}
    </div>
  );
}