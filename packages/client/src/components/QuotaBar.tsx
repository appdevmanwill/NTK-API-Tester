interface QuotaBarProps {
  remaining: number | null;
  size?: number;
}

export default function QuotaBar({ remaining, size = 40 }: QuotaBarProps) {
  if (remaining === null || remaining === undefined) {
    return (
      <div className="flex items-center justify-center" style={{ width: size, height: size }}>
        <span className="text-xs text-gray-400">—</span>
      </div>
    );
  }

  const color = remaining > 50 ? "#10B981" : remaining > 20 ? "#F59E0B" : "#EF4444";
  const radius = (size - 6) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (remaining / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size/2} cy={size/2} r={radius} fill="none" stroke="#E5E7EB" strokeWidth={4} />
        <circle cx={size/2} cy={size/2} r={radius} fill="none" stroke={color} strokeWidth={4} strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round" />
      </svg>
      <span className="absolute text-[10px] font-semibold text-gray-700">{remaining}%</span>
    </div>
  );
}
