/** The prototype's logo symbol, gradients and wave, shared by every screen. */
export function Sprite() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#bfeaff" />
        </linearGradient>
        <linearGradient id="gd" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe08a" />
          <stop offset=".5" stopColor="#ffb52e" />
          <stop offset="1" stopColor="#ff8a1f" />
        </linearGradient>
        <symbol id="logo" viewBox="0 0 100 112">
          <path d="M50 4 94 20v36c0 28-19 46-44 54C25 102 6 84 6 56V20z" fill="none" stroke="url(#lg)" strokeWidth="5" strokeLinejoin="round" />
          <path d="M50 15 83 27v28c0 21-14 36-33 43C31 91 17 76 17 55V27z" fill="#ffffff1c" stroke="#ffffff88" strokeWidth="1.2" />
          <path d="M29 36 50 82 71 36" fill="none" stroke="url(#lg)" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M39 36 50 60 61 36" fill="none" stroke="#ffffff77" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M50 24 57 33 50 42 43 33z" fill="url(#gd)" stroke="#fff" strokeWidth="1.5" />
        </symbol>
        <symbol id="wv" viewBox="0 0 360 40" preserveAspectRatio="none">
          <path d="M0 40V20C60 0 110 6 170 18s120 12 190-2v24z" fill="#fff" />
        </symbol>
      </defs>
    </svg>
  );
}

export function Logo({ width = 26, height = 29 }: { width?: number; height?: number }) {
  return (
    <svg width={width} height={height} aria-hidden="true">
      <use href="#logo" />
    </svg>
  );
}

export function Wave() {
  return (
    <svg className="wave" aria-hidden="true">
      <use href="#wv" />
    </svg>
  );
}

export function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="hd">
      <Logo width={54} height={60} />
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <Wave />
    </div>
  );
}
