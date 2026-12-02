interface TacticalLogoProps {
  className?: string;
}

export function TacticalLogo({ className = 'w-7 h-7' }: TacticalLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="2"
        stroke="#3A404A"
        strokeWidth="1.5"
      />
      <path d="M2 8V2H8" stroke="#C8A24A" strokeWidth="2" />
      <path d="M24 2H30V8" stroke="#C8A24A" strokeWidth="2" />
      <path d="M30 24V30H24" stroke="#C8A24A" strokeWidth="2" />
      <path d="M8 30H2V24" stroke="#C8A24A" strokeWidth="2" />
      <rect x="8" y="9" width="16" height="2.5" fill="#EEF1F4" />
      <rect x="8" y="14.75" width="11" height="2.5" fill="#C8A24A" />
      <rect x="8" y="20.5" width="14" height="2.5" fill="#8C95A2" />
    </svg>
  );
}
