const portraits = [
  <>
    <path fill="#bd551e" d="M9 31L9 7Q17 8 26 17H39Q51 5 56 7L55 34Z" />
    <path fill="#5a3026" d="M13 22V12L24 19M41 19L53 12V23" />
    <path fill="#f49437" d="M0 64Q-2 18 32 14Q66 17 64 64Z" />
    <path fill="#fff5db" d="M1 35Q12 31 23 41Q32 28 41 41Q53 31 63 35V64H1" />
    <path fill="#462d28" d="M26 39q6-3 12 0l-6 6z" />
    <path
      d="M32 44q-6 9-11 1m11-1q6 9 11 1M14 33q4-5 8 0m19 0q4-5 8 0"
      stroke="#452520"
      fill="none"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
    <path d="M16 26l4-2m23 0 4 2" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
  </>,
  <>
    <circle cx="43" cy="20" r="12" fill="#ffe8ac" />
    <path fill="#748ca1" d="M0 16L24 39L43 25L64 41V64H0" />
    <path fill="#284878" d="M0 45L27 12L64 57V64H0" />
    <path fill="#fff" d="M12 30L27 12L42 30L30 25L29 31L24 24Z" />
    <path fill="#112d52" d="M0 36l30 12L64 33V64H0" />
    <path fill="#a5d6ed" d="M36 48l-7 5 22 3-28 5 8-4-14-3z" />
  </>,
  <>
    <circle cx="32" cy="32" r="21" fill="#141821" />
    <path fill="#e5d6ff" d="M32 8L53 20L32 32L11 20Z" />
    <path fill="#b59af6" d="M11 23L31 35V56L11 44Z" />
    <path fill="#7862ee" d="M53 23L34 35V56L53 44Z" />
  </>,
  <>
    <circle cx="33" cy="32" r="18" fill="#f8a76c" />
    <path
      d="M16 28Q-3 47 33 41T47 24"
      fill="none"
      stroke="#ffddbd"
      strokeWidth="4"
      transform="rotate(-25 32 32)"
    />
    <path d="M11 12h7m-3.5-3.5v7M47 49h8m-4-4v8" stroke="white" strokeWidth="2" />
  </>,
  <>
    <path d="M0 47Q25 12 42 36L64 32V64H0" fill="#1f9e87" />
    <path d="M0 39Q19 57 41 40T64 13V64H0" fill="#0a5f56" />
    <circle cx="19" cy="19" r="8" fill="#fff8d7" />
    <path d="M0 45Q24 60 60 34" fill="none" stroke="#71ded5" strokeWidth="3" />
  </>,
  <>
    <path fill="#313241" d="M8 64L10 9L24 19Q32 16 42 19L55 9L57 64" />
    <ellipse cx="23" cy="34" rx="5.5" ry="6.5" fill="#fee182" />
    <ellipse cx="43" cy="34" rx="5.5" ry="6.5" fill="#fee182" />
    <path d="M24 31v6M42 31v6" stroke="#34201d" strokeWidth="3" />
    <path fill="#f5c0ad" d="M29 41H36L32 45Z" />
  </>,
  <>
    <path d="M7 37h50L32 8z" fill="#ffdc78" />
    <circle cx="32" cy="36" r="14" fill="#fff" />
    <path d="M10 48h44L32 31z" fill="#1b5659" />
  </>,
  <>
    <path d="M14 37Q8 27 19 25Q22 9 35 18Q50 13 49 29Q64 36 51 42H14Z" fill="#fff" />
    <path d="M26 39L22 49L32 48L28 59L44 43H35L39 36" fill="#ffc447" />
  </>,
];
const palette = ["#ffd680", "#87c8ef", "#171924", "#343461", "#9ce0cb", "#fc9474", "#f09366", "#5aa1f6"];
export function GroupAvatar({ group, size = 28 }: { group: string; size?: number }) {
  const id = Math.abs(Number(group.slice(-6))) % portraits.length || 0;
  return (
    <svg
      aria-hidden="true"
      className="shrink-0 rounded-full outline-1 -outline-offset-1 outline-black/5 dark:outline-white/10"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      style={{ background: palette[id] }}
    >
      {portraits[id]}
    </svg>
  );
}
