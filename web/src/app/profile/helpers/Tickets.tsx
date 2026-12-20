export function Tickets() {
  return (
    <svg
      viewBox="0 0 130 135"
      aria-hidden
      className="pointer-events-none absolute -end-1 top-3 w-[32%] max-w-36 rtl:-scale-x-100"
    >
      <defs>
        <path
          id="pass"
          d="M8 0H62Q70 0 70 8V67a6 6 0 0 0 0 12v17q0 8-8 8H8q-8 0-8-8V79a6 6 0 0 0 0-12V8q0-8 8-8Z"
        />
        <path id="spark" d="M0-8Q1-1 7 0Q1 1 0 8Q-1 1-7 0Q-1-1 0-8" />
      </defs>
      <circle cx="69" cy="73" r="54" fill="#ffffff" opacity=".06" />
      <g transform="translate(18 22) rotate(-14 35 52)">
        <use href="#pass" fill="#64dac3" />
        <rect
          x="6"
          y="6"
          rx="4"
          width="58"
          height="59"
          fill="none"
          stroke="#126766"
          strokeWidth="2"
        />
        <path
          d="M9 74H61"
          stroke="#126766"
          strokeDasharray="4 3"
          strokeWidth="2"
        />
      </g>
      <g transform="translate(46 18) rotate(17 35 52)">
        <use href="#pass" y="5" fill="#072d36" opacity=".35" />
        <use href="#pass" fill="#ffda86" />
        <rect
          x="6"
          y="6"
          rx="4"
          width="58"
          height="59"
          fill="#ffe7b4"
          stroke="#c98839"
          strokeWidth="1.5"
        />
        <path
          d="M35 13l7 15 16 2-12 12 3 16-14-8-14 8 3-16-12-12 16-2Z"
          fill="#e46538"
        />
        <path
          d="M9 73H61"
          stroke="#b67a37"
          strokeDasharray="4 3"
          strokeWidth="2"
        />
        <path
          d="M11 89h48"
          stroke="#34403e"
          strokeWidth="12"
          strokeDasharray="2 2 4 2 1 3 1 1 3 2"
        />
      </g>
      <use href="#spark" x="21" y="14" fill="#ffda86" />
      <use href="#spark" x="111" y="111" fill="#8ef2d8" />
      <use href="#spark" x="7" y="87" fill="white" />
    </svg>
  );
}
