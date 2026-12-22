export default function Logo({ size, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`wordmark ${className}`} style={size ? { fontSize: size } : undefined}>
      SAFSEY
    </span>
  );
}
