/** Night sky with slowly drifting woven threads. Purely decorative. */
export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="absolute -left-1/4 -top-1/3 size-[80vmax] rounded-full bg-violet/15 blur-[120px]" />
      <div className="absolute -bottom-1/3 -right-1/4 size-[70vmax] rounded-full bg-ember/10 blur-[120px]" />
      <div className="absolute left-1/2 top-[10%] size-[30vmax] -translate-x-1/2 rounded-full bg-moon/5 blur-[100px]" />
      <svg className="absolute inset-0 size-full opacity-40" preserveAspectRatio="none" viewBox="0 0 400 800">
        <defs>
          <linearGradient id="nw-thread" x1="0" x2="1">
            <stop offset="0" stopColor="#f2c98b" stopOpacity="0" />
            <stop offset=".5" stopColor="#e8798f" stopOpacity=".6" />
            <stop offset="1" stopColor="#8b6cf6" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[140, 300, 470, 640].map((y, i) => (
          <path
            key={y}
            d={`M-20 ${y} C 100 ${y - 80}, 300 ${y + 80}, 420 ${y}`}
            fill="none"
            stroke="url(#nw-thread)"
            strokeWidth="0.8"
            className="animate-drift"
            style={{ animationDelay: `${i * -4}s` }}
          />
        ))}
      </svg>
    </div>
  );
}
